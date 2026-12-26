import { execFile } from "child_process";
import * as vscode from "vscode";
import * as commit from "./commands/commit";
import * as providers from "./utils/providers";
import {
	applyLineEdit,
	buildDocEdit,
	buildReplaceEdit,
	declarationTop,
	dedent,
	extractCode,
	identOf,
	isFunctionLikeDecl,
	isTestSymbol,
	type LineEdit,
	signatureLine,
	splitAnswer,
} from "./utils/text";

type ActionType = "replace" | "doc" | "newFile" | "chat";
type Via = "chat" | "direct";
type ApiKind = "replace" | "doc" | "newFile" | "explain";

interface LensAction {
	id: string;
	title: string;
	prompt: string;
	type?: ActionType;
	via?: Via;
	provider?: string;
	model?: string;
	apiType?: ApiKind;
	apiPrompt?: string;
	more?: boolean;
	hideInTests?: boolean;
	enabled?: boolean;
}

interface Job {
	uri: vscode.Uri;
	sigLine: number;
	endLine: number;
	name: string;
	action: LensAction;
	input?: string;
	at: number;
}

interface Prepared {
	job: Job;
	doc: vscode.TextDocument;
	lines: string[];
	top: number;
	version: number;
	basePrompt: string;
	type: ApiKind;
	source?: string;
}

const SECTION = "codelensAi";
const cfg = () => vscode.workspace.getConfiguration(SECTION);
// Alguns forks (ex.: sem Copilot) não expõem vscode.lm / vscode.chat: nunca assumir que existem.
const lmAvailable = () => typeof (vscode as unknown as { lm?: { selectChatModels?: unknown } }).lm?.selectChatModels === "function";
let hasChatParticipant = false;
const splitLines = (text: string) => text.split(/\r?\n/);

const KIND_MAP: Record<string, vscode.SymbolKind> = {
	Class: vscode.SymbolKind.Class,
	Interface: vscode.SymbolKind.Interface,
	Struct: vscode.SymbolKind.Struct,
	Function: vscode.SymbolKind.Function,
	Method: vscode.SymbolKind.Method,
	Constructor: vscode.SymbolKind.Constructor,
	Object: vscode.SymbolKind.Object,
};

// Contêineres onde vale a pena descer para achar métodos.
const CONTAINERS = new Set<vscode.SymbolKind>([
	vscode.SymbolKind.Class,
	vscode.SymbolKind.Interface,
	vscode.SymbolKind.Struct,
	vscode.SymbolKind.Namespace,
	vscode.SymbolKind.Module,
	vscode.SymbolKind.Object,
]);

// TypeScript/JavaScript: `const X = { ... }` e `const f = () => {}` chegam como Constant/Variable/Property/Field.
const VALUE_KINDS = new Set<vscode.SymbolKind>([vscode.SymbolKind.Constant, vscode.SymbolKind.Variable, vscode.SymbolKind.Property, vscode.SymbolKind.Field]);

const WHAT: Record<Exclude<ActionType, "chat">, string> = {
	replace: "o trecho completo reescrito (mesma linguagem)",
	doc: "apenas o comentário de documentação, sem a assinatura nem o corpo do método",
	newFile: "o arquivo de testes completo",
};

function formatHint(type: Exclude<ActionType, "chat">, withExplanation: boolean): string {
	return withExplanation
		? `FORMATO DA RESPOSTA: um único bloco de código contendo ${WHAT[type]}, seguido de uma explicação curta em português (até 6 tópicos) do que mudou e por quê. Nada antes do bloco de código.`
		: `FORMATO DA RESPOSTA: responda SOMENTE com um único bloco de código contendo ${WHAT[type]}, sem texto antes ou depois do bloco.`;
}

let state: vscode.Memento;
let pending: Job | undefined;
let out: vscode.OutputChannel;

const log = (m: string) => out.appendLine(`[${new Date().toISOString()}] ${m}`);

function describe(err: unknown): string {
	if (err instanceof vscode.LanguageModelError) return `[${err.code}] ${err.message}`;
	return err instanceof Error ? err.message : String(err);
}

function activeActions(): LensAction[] {
	// actionOverrides: troca provedor/modelo de uma ação pelo id, sem copiar a lista inteira de ações.
	const overrides = cfg().get<Record<string, { provider?: string; model?: string }>>("actionOverrides", {});
	return cfg()
		.get<LensAction[]>("actions", [])
		.filter((a) => a.enabled !== false)
		.map((a) => {
			const o = overrides[a.id];
			return o ? { ...a, provider: o.provider || a.provider, model: o.model || a.model } : a;
		});
}

function viaOf(a: LensAction): Via {
	if (a.via) return a.via;
	return a.type === "doc" || a.type === "newFile" ? "direct" : "chat";
}

// ───────────────────────── CodeLens ─────────────────────────

class CodeLensAiProvider implements vscode.CodeLensProvider {
	private readonly emitter = new vscode.EventEmitter<void>();
	readonly onDidChangeCodeLenses = this.emitter.event;

	refresh() {
		this.emitter.fire();
	}

	async provideCodeLenses(doc: vscode.TextDocument, token: vscode.CancellationToken) {
		if (!cfg().get<boolean>("enabled", true)) return [];
		if (!cfg().get<string[]>("languages", []).includes(doc.languageId)) return [];

		const actions = activeActions();
		if (!actions.length) return [];

		const kinds = new Set(
			cfg()
				.get<string[]>("symbolKinds", [])
				.map((k) => KIND_MAP[k])
				.filter((k) => k !== undefined)
		);
		const minLines = cfg().get<number>("minLines", 3);

		const symbols = await vscode.commands.executeCommand<vscode.DocumentSymbol[]>("vscode.executeDocumentSymbolProvider", doc.uri);
		if (!symbols || token.isCancellationRequested) return [];

		const lines = splitLines(doc.getText());
		const lenses: vscode.CodeLens[] = [];
		const inTestFile = cfg()
			.get<string[]>("testFilePatterns", [])
			.some((pattern) => vscode.languages.match({ pattern }, doc) > 0);
		// Vários provedores de símbolos (ex.: duas extensões de PHP) podem devolver o mesmo símbolo.
		const seen = new Set<string>();

		const visit = (list: vscode.DocumentSymbol[]) => {
			for (const s of list) {
				const ident = identOf(s.name);
				const key = `${ident}|${s.range.end.line}`;
				// Constantes/variáveis: função (arrow/function) ou objeto-contêiner (const X = { métodos }).
				let kind: vscode.SymbolKind = s.kind;
				let sig = -1;
				if (VALUE_KINDS.has(s.kind)) {
					sig = signatureLine(lines, s.range.start.line, s.range.end.line, s.selectionRange.start.line, ident);
					if (isFunctionLikeDecl(lines, sig, s.range.end.line)) kind = vscode.SymbolKind.Function;
					else if (s.children.length) kind = vscode.SymbolKind.Object;
				}
				if (kinds.has(kind) && !seen.has(key)) {
					// Âncora na linha da assinatura (não no docblock, que em alguns provedores faz parte do range).
					if (sig < 0) sig = signatureLine(lines, s.range.start.line, s.range.end.line, s.selectionRange.start.line, ident);
					if (s.range.end.line - sig + 1 >= minLines) {
						seen.add(key);
						const at = new vscode.Range(sig, 0, sig, 0);
						// Em código de teste, esconde as ações marcadas com hideInTests (padrão: Testes).
						const isTest = inTestFile || isTestSymbol(lines, declarationTop(lines, sig), sig, ident);
						const shown = isTest ? actions.filter((x) => !x.hideInTests) : actions;
						for (const a of shown.filter((x) => !x.more)) {
							lenses.push(
								new vscode.CodeLens(at, {
									title: a.title,
									tooltip: `${a.title}: ${s.name}`,
									command: "codelensAi.run",
									arguments: [doc.uri, sig, s.range.end.line, s.name, a.id],
								})
							);
						}
						const extra = shown.filter((x) => x.more);
						if (extra.length) {
							lenses.push(
								new vscode.CodeLens(at, {
									title: "Mais…",
									tooltip: extra.map((x) => x.title).join(" · "),
									command: "codelensAi.more",
									arguments: [doc.uri, sig, s.range.end.line, s.name],
								})
							);
						}
					}
				}
				// Desce apenas em contêineres (classe → métodos), nunca em funções internas.
				if (CONTAINERS.has(kind) && s.children.length) visit(s.children);
			}
		};
		visit(symbols);
		return lenses;
	}
}

// ───────────────────────── Modelo ─────────────────────────

interface ModelChoice {
	model?: vscode.LanguageModelChat;
	cancelled?: boolean;
}

let lastModelLabel = "";

async function chooseModel(models: vscode.LanguageModelChat[], placeholder: string) {
	const items = models.map((m) => ({ label: m.name, description: `${m.vendor} · ${m.family}`, detail: m.id, model: m }));
	return (await vscode.window.showQuickPick(items, { placeHolder: placeholder, matchOnDescription: true }))?.model;
}

async function pickModel(preferId?: string): Promise<ModelChoice> {
	if (!lmAvailable()) return {};
	// Ações diretas não enxergam o seletor do chat: usa o modelo fixado, senão o último visto no chat.
	const saved = preferId || cfg().get<string>("modelId", "") || state.get<string>("lastChatModelId", "");
	if (saved) {
		const m = await vscode.lm.selectChatModels({ id: saved });
		if (m.length) return { model: m[0] };
		log(`modelo "${saved}" não está disponível; escolhendo outro.`);
	}

	const all = await vscode.lm.selectChatModels({});
	const copilot = all.filter((m) => m.vendor === "copilot");
	const pool = copilot.length ? copilot : all;
	log(`modelos disponíveis: ${all.map((m) => `${m.vendor}/${m.id}`).join(", ") || "nenhum"}`);
	if (!pool.length) return {};
	if (pool.length === 1) return { model: pool[0] };

	// Primeira ação direta sem modelo definido: pergunta uma vez e grava a escolha.
	const chosen = await chooseModel(pool, "Qual modelo usar nas ações diretas? Dica: o mesmo selecionado no chat. A escolha fica salva.");
	if (!chosen) return { cancelled: true };
	await cfg().update("modelId", chosen.id, vscode.ConfigurationTarget.Global);
	return { model: chosen };
}

async function askModel(prompt: string, title: string, preferId?: string, outer?: vscode.CancellationToken): Promise<string | undefined> {
	const picked = await pickModel(preferId);
	if (picked.cancelled) return undefined;
	if (!picked.model) {
		throw new Error(
			lmAvailable()
				? "Nenhum modelo de linguagem disponível (instale/entre no GitHub Copilot)."
				: "Este IDE não expõe a API de modelos do VS Code (usada pelo provedor GitHub Copilot)."
		);
	}
	const model = picked.model;
	lastModelLabel = model.name;
	log(`usando modelo ${model.vendor}/${model.id}`);

	const send = async (token: vscode.CancellationToken) => {
		const response = await model.sendRequest([vscode.LanguageModelChatMessage.User(prompt)], {}, token);
		let text = "";
		for await (const chunk of response.text) text += chunk;
		return token.isCancellationRequested ? undefined : text;
	};
	if (outer) return send(outer);
	return vscode.window.withProgress({ location: vscode.ProgressLocation.Notification, title, cancellable: true }, (_p, token) => send(token));
}

const isQuotaError = (msg: string) => /credit|quota|limit/i.test(msg);

// ───────────────────────── Aplicação no código ─────────────────────────

const proposals = new Map<string, string>();
class ProposalProvider implements vscode.TextDocumentContentProvider {
	provideTextDocumentContent(uri: vscode.Uri): string {
		return proposals.get(uri.toString()) ?? "";
	}
}

async function applyEdit(doc: vscode.TextDocument, e: LineEdit): Promise<boolean> {
	const eol = doc.eol === vscode.EndOfLine.CRLF ? "\r\n" : "\n";
	const textLines = e.text.split("\n");
	const last = doc.lineCount - 1;
	let range: vscode.Range;
	let text: string;
	if (e.end < e.start) {
		range = new vscode.Range(e.start, 0, e.start, 0);
		text = textLines.join(eol) + eol;
	} else if (e.end >= last) {
		range = new vscode.Range(e.start, 0, last, doc.lineAt(last).text.length);
		text = textLines.join(eol);
	} else {
		range = new vscode.Range(e.start, 0, e.end + 1, 0);
		text = textLines.join(eol) + eol;
	}
	const we = new vscode.WorkspaceEdit();
	we.replace(doc.uri, range, text);
	return vscode.workspace.applyEdit(we);
}

async function prepare(job: Job, opts: { api?: boolean } = {}): Promise<Prepared | undefined> {
	const doc = await vscode.workspace.openTextDocument(job.uri);
	await vscode.window.showTextDocument(doc, { preview: false, preserveFocus: true });
	const lines = splitLines(doc.getText());
	const top = declarationTop(lines, job.sigLine);
	const code = dedent(lines.slice(top, job.endLine + 1).join("\n"));
	let type: ApiKind;
	let template = job.action.prompt;
	if (opts.api) {
		// Sem chat: ações do tipo "chat" viram explicação; Testes usa apiType/apiPrompt.
		template = job.action.apiPrompt ?? job.action.prompt;
		const t = job.action.type ?? "replace";
		type = job.action.apiType ?? (t === "chat" ? "explain" : t);
	} else {
		const t = (job.action.type ?? "replace") as ActionType;
		if (t === "chat") return undefined;
		type = t;
	}
	const basePrompt = template.replace(/\{\{(\w+)\}\}/g, (_, k) => {
		const vars: Record<string, string> = {
			code,
			language: doc.languageId,
			file: vscode.workspace.asRelativePath(job.uri),
			name: job.name,
			input: job.input ?? "",
		};
		return vars[k] ?? "";
	});
	return { job, doc, lines, top, version: doc.version, basePrompt, type };
}

type Outcome = "applied" | "discarded" | "stale" | "opened";

/** Coloca o resultado no código (ou em um novo editor, no caso de testes). */
async function deliver(p: Prepared, result: string): Promise<Outcome> {
	const { doc, lines, job } = p;

	if (p.type === "newFile") {
		const t = await vscode.workspace.openTextDocument({ language: doc.languageId, content: result });
		await vscode.window.showTextDocument(t, vscode.ViewColumn.Beside);
		return "opened";
	}

	const edit = p.type === "doc" ? buildDocEdit(lines, job.sigLine, p.top, job.endLine, doc.languageId, result) : buildReplaceEdit(lines, p.top, job.endLine, result);

	const apply = async (): Promise<Outcome> => {
		if (doc.version !== p.version) {
			vscode.window.showWarningMessage("CodeLens AI: o arquivo mudou durante a geração. Nada foi aplicado.");
			return "stale";
		}
		await applyEdit(doc, edit);
		vscode.window.setStatusBarMessage(`CodeLens AI: "${job.action.title}" aplicado em ${job.name}${p.source ? ` · ${p.source}` : ""} (Ctrl+Z desfaz).`, 6000);
		return "applied";
	};

	if (cfg().get<string>("applyMode", "apply") === "diff") {
		const proposed = vscode.Uri.from({ scheme: "codelens-ai", path: job.uri.path, query: String(Date.now()) });
		proposals.set(proposed.toString(), applyLineEdit(lines, edit).join("\n"));
		await vscode.commands.executeCommand("vscode.diff", job.uri, proposed, `CodeLens AI · ${job.action.title} · ${job.name}`);
		const choice = await vscode.window.showInformationMessage(`Aplicar "${job.action.title}" em ${job.name}?`, "Aplicar", "Descartar");
		proposals.delete(proposed.toString());
		return choice === "Aplicar" ? apply() : "discarded";
	}
	return apply();
}

// ───────────────────────── Caminho direto ─────────────────────────

async function runDirect(job: Job, retried = false) {
	const p = await prepare(job);
	if (!p) return;
	const prompt = `${p.basePrompt}\n\n${formatHint(p.type as Exclude<ActionType, "chat">, false)}`;

	let answer: string | undefined;
	try {
		answer = await askModel(prompt, `CodeLens AI · ${job.action.title} · ${job.name}…`, job.action.model);
	} catch (err) {
		const msg = describe(err);
		log(`falha em "${job.action.id}" (${job.name}) com ${lastModelLabel || "modelo desconhecido"}: ${msg}`);
		if (!lmAvailable()) {
			const c = await vscode.window.showWarningMessage(
				"CodeLens AI: este IDE não expõe a API de modelos do VS Code, usada pelo provedor GitHub Copilot. Use um provedor por API (Anthropic, OpenAI, Gemini, DeepSeek, Ollama…).",
				"Escolher provedor de IA"
			);
			if (c && (await selectProvider())) await dispatch(job);
			return;
		}
		if (cfg().get<boolean>("fallbackToChat", false)) {
			await sendPlainChat(p.basePrompt);
			vscode.window.showInformationMessage(`CodeLens AI: não consegui gerar direto (${msg}). Abri o chat.`);
			return;
		}
		const quota = isQuotaError(msg);
		const text = quota
			? `CodeLens AI: o modelo "${lastModelLabel}" atingiu o limite de créditos do Copilot. Escolha outro modelo (por exemplo, um que o seu chat ainda aceite).`
			: `CodeLens AI: não consegui gerar direto no código. ${msg}`;
		const choice = await vscode.window.showErrorMessage(text, quota ? "Escolher outro modelo" : "Escolher modelo", "Abrir no chat", "Ver log");
		if (choice === "Escolher outro modelo" || choice === "Escolher modelo") {
			if ((await selectModel()) && !retried) await runDirect(job, true);
		} else if (choice === "Abrir no chat") await sendPlainChat(p.basePrompt);
		else if (choice === "Ver log") out.show();
		return;
	}
	if (answer === undefined) return;

	const code = extractCode(answer);
	if (!code.trim()) {
		vscode.window.showWarningMessage("CodeLens AI: o modelo não devolveu código.");
		return;
	}
	await deliver(p, code);
}

// ───────────────────────── Caminho via chat (participante) ─────────────────────────

async function sendPlainChat(prompt: string) {
	const chatCommand = cfg().get<string>("chatCommand", "workbench.action.chat.open");
	try {
		await vscode.commands.executeCommand(chatCommand, { query: prompt });
	} catch {
		await vscode.env.clipboard.writeText(prompt);
		vscode.window.showWarningMessage(`CodeLens AI: não consegui abrir o chat (${chatCommand}). O prompt foi copiado para a área de transferência.`);
	}
}

async function runViaChat(job: Job) {
	pending = job;
	try {
		// mode "ask": participantes (@) não existem no modo Agent.
		await vscode.commands.executeCommand("workbench.action.chat.open", {
			query: `@codelens ${job.action.title}: ${job.name}`,
			mode: "ask",
		});
	} catch {
		pending = undefined;
		await runDirect(job);
		return;
	}
	// Se o participante não responder (IDE sem suporte), não deixa o job pendurado.
	setTimeout(() => {
		if (pending === job) {
			pending = undefined;
			vscode.window.showWarningMessage('CodeLens AI: o chat não acionou o participante @codelens. Defina "via": "direct" nas ações para aplicar sem o chat.');
		}
	}, 20000);
}

const chatHandler: vscode.ChatRequestHandler = async (request, _ctx, stream, token) => {
	const job = pending && Date.now() - pending.at < 120000 ? pending : undefined;
	pending = undefined;
	if (!job) {
		stream.markdown("Clique em uma ação do CodeLens acima de uma função ou classe para começar.");
		return {};
	}

	try {
		const p = await prepare(job);
		if (!p) return {};
		await state.update("lastChatModelId", request.model.id);

		stream.progress(`${job.action.title} · ${job.name}…`);
		const response = await request.model.sendRequest(
			[vscode.LanguageModelChatMessage.User(`${p.basePrompt}\n\n${formatHint(p.type as Exclude<ActionType, "chat">, true)}`)],
			{},
			token
		);
		let text = "";
		for await (const chunk of response.text) text += chunk;

		const { code, explanation } = splitAnswer(text);
		if (!code.trim()) {
			stream.markdown(`${text}\n\n_Não encontrei bloco de código na resposta; nada foi aplicado._`);
			return {};
		}

		const outcome = await deliver(p, code);
		const status: Record<Outcome, string> = {
			applied: "aplicado em",
			opened: "gerado para",
			discarded: "descartado para",
			stale: "não aplicado (o arquivo mudou) em",
		};
		stream.markdown(`**${job.action.title}** ${status[outcome]} `);
		stream.anchor(new vscode.Location(job.uri, new vscode.Position(job.sigLine, 0)), job.name);
		stream.markdown(outcome === "applied" ? " (`Ctrl+Z` desfaz)." : ".");
		if (explanation) stream.markdown(`\n\n${explanation}`);
	} catch (err) {
		log(`falha no chat (${job.action.id}): ${describe(err)}`);
		stream.markdown(`Não consegui concluir: ${describe(err)}`);
	}
	return {};
};

// ───────────────────────── Provedores por API ─────────────────────────

type ProviderChoice = "copilot" | providers.ApiProviderId;

const PROVIDER_LABEL: Record<ProviderChoice, string> = {
	copilot: "GitHub Copilot",
	...(Object.fromEntries(Object.entries(providers.PRESETS).map(([k, v]) => [k, v.label])) as Record<providers.ApiProviderId, string>),
};
const API_IDS = Object.keys(providers.PRESETS) as providers.ApiProviderId[];

interface ProviderSettings {
	model?: string;
	baseUrl?: string;
	protocol?: string;
}

let secrets: vscode.SecretStorage;
let expl: vscode.OutputChannel;
let statusItem: vscode.StatusBarItem;
let explMarkdown = "";
const explChanged = new vscode.EventEmitter<vscode.Uri>();
const EXPL_URI = vscode.Uri.from({ scheme: "codelens-ai-expl", path: "/Explicacao-CodeLens-AI.md" });

class ExplanationProvider implements vscode.TextDocumentContentProvider {
	readonly onDidChange = explChanged.event;
	provideTextDocumentContent(): string {
		return explMarkdown;
	}
}

const secretKey = (id: providers.ApiProviderId) => `codelensAi.apiKey.${id}`;

function currentProvider(action?: LensAction): ProviderChoice {
	const id = (action?.provider || cfg().get<string>("provider", "copilot")) as ProviderChoice;
	return id === "copilot" || id in providers.PRESETS ? id : "copilot";
}

function providerSettings(id: providers.ApiProviderId): ProviderSettings {
	return cfg().get<Record<string, ProviderSettings>>("providers", {})[id] ?? {};
}

function resolveTarget(id: providers.ApiProviderId, action?: LensAction) {
	const preset = providers.PRESETS[id];
	const s = providerSettings(id);
	const protocol: providers.Protocol = id === "custom" ? (s.protocol === "anthropic" ? "anthropic" : "openai") : preset.protocol;
	return {
		protocol,
		baseUrl: s.baseUrl || preset.baseUrl,
		model: action?.model || s.model || "",
		needsKey: preset.needsKey,
		label: preset.label,
	};
}

function timeoutFor(id: providers.ApiProviderId): number {
	const s = cfg().get<number>("timeoutSeconds", 0);
	return (s > 0 ? s : id === "ollama" ? 300 : 120) * 1000;
}

function updateStatusBar() {
	const id = currentProvider();
	if (id === "copilot") {
		statusItem.hide();
		return;
	}
	const model = providerSettings(id).model;
	statusItem.text = `$(sparkle) CodeLens AI · ${PROVIDER_LABEL[id]}`;
	statusItem.tooltip = `CodeLens AI usa ${PROVIDER_LABEL[id]}${model ? ` (${model})` : ""}. As ações rodam direto, sem o chat. Clique para trocar o provedor.`;
	statusItem.show();
}

async function pickApiProvider(placeHolder: string): Promise<providers.ApiProviderId | undefined> {
	const items = await Promise.all(
		API_IDS.map(async (id) => ({
			label: PROVIDER_LABEL[id],
			description: (await secrets.get(secretKey(id))) ? "chave definida" : providers.PRESETS[id].needsKey ? "sem chave" : "",
			id,
		}))
	);
	return (await vscode.window.showQuickPick(items, { placeHolder }))?.id;
}

async function setApiKey(id?: providers.ApiProviderId): Promise<string | undefined> {
	const target = id ?? (await pickApiProvider("Para qual provedor definir a chave de API?"));
	if (!target) return undefined;
	const key = await vscode.window.showInputBox({
		prompt: `Chave de API · ${PROVIDER_LABEL[target]}`,
		placeHolder: "Cole a chave (fica no cofre do VS Code, nunca no settings.json)",
		password: true,
		ignoreFocusOut: true,
	});
	if (!key?.trim()) return undefined;
	await secrets.store(secretKey(target), key.trim());
	vscode.window.setStatusBarMessage(`CodeLens AI: chave de ${PROVIDER_LABEL[target]} salva.`, 4000);
	return key.trim();
}

async function clearApiKey() {
	const target = await pickApiProvider("Remover a chave de qual provedor?");
	if (!target) return;
	await secrets.delete(secretKey(target));
	vscode.window.setStatusBarMessage(`CodeLens AI: chave de ${PROVIDER_LABEL[target]} removida.`, 4000);
}

async function selectProvider(): Promise<boolean> {
	const active = currentProvider();
	const ids: ProviderChoice[] = ["copilot", ...API_IDS];
	const choice = await vscode.window.showQuickPick(
		ids.map((id) => ({
			label: PROVIDER_LABEL[id],
			description: id === active ? "● ativo" : id === "copilot" ? "chat do Copilot, com @codelens" : "direto, sem chat",
			id,
		})),
		{ placeHolder: "Provedor de IA do CodeLens AI" }
	);
	if (!choice) return false;
	let target = vscode.ConfigurationTarget.Global;
	if (vscode.workspace.workspaceFolders?.length) {
		const scope = await vscode.window.showQuickPick(["Em todos os projetos", "Só neste workspace"], {
			placeHolder: "Onde aplicar a escolha?",
		});
		if (!scope) return false;
		if (scope === "Só neste workspace") target = vscode.ConfigurationTarget.Workspace;
	}
	await cfg().update("provider", choice.id, target);
	updateStatusBar();
	// Em seguida, o que faltar (endereço, modelo, chave) é pedido em sequência, sem precisar acionar de novo.
	return ensureProviderReady(choice.id);
}

/** Completa, em sequência, o que falta para o provedor funcionar (endereço → modelo → chave). Devolve true se ficou pronto. */
async function ensureProviderReady(id: ProviderChoice): Promise<boolean> {
	if (id === "copilot") {
		if (lmAvailable()) return true;
		vscode.window.showWarningMessage("CodeLens AI: este IDE não expõe a API de modelos do VS Code (usada pelo Copilot). Escolha um provedor por API.");
		return false;
	}
	if (id === "custom" && !resolveTarget(id).baseUrl) {
		const url = (
			await vscode.window.showInputBox({
				prompt: "Endereço base do serviço compatível (ex.: https://openrouter.ai/api/v1)",
				ignoreFocusOut: true,
				validateInput: (v) => (/^https:\/\/|^http:\/\/(localhost|127\.0\.0\.1)/.test(v.trim()) ? undefined : "Use https:// (ou http:// só para localhost)."),
			})
		)?.trim();
		if (!url) return false;
		const all = { ...cfg().get<Record<string, ProviderSettings>>("providers", {}) };
		all.custom = { ...(all.custom ?? {}), baseUrl: url };
		await cfg().update("providers", all, vscode.ConfigurationTarget.Global);
	}
	const t = resolveTarget(id);
	if (!t.model && !(await selectApiModel(id))) return false; // já pede a chave antes de listar os modelos
	if (t.needsKey && !(await secrets.get(secretKey(id))) && !(await setApiKey(id))) return false;
	return true;
}

function effectiveChoice(overrideProvider?: string): ProviderChoice {
	const w = overrideProvider || cfg().get<string>("provider", "copilot");
	return w === "copilot" || w in providers.PRESETS ? (w as ProviderChoice) : "copilot";
}

/** Antes de começar: se o provedor não está utilizável, guia a configuração completa e só então segue. */
async function readyOrChoose(choice: ProviderChoice): Promise<boolean> {
	if (choice === "copilot" && !lmAvailable()) {
		const c = await vscode.window.showWarningMessage(
			"CodeLens AI: este IDE não expõe a API de modelos do VS Code (usada pelo Copilot). Quer escolher um provedor por API agora?",
			"Escolher provedor de IA"
		);
		return c ? selectProvider() : false;
	}
	return ensureProviderReady(choice);
}

async function saveProviderModel(id: providers.ApiProviderId, model: string) {
	const all = { ...cfg().get<Record<string, ProviderSettings>>("providers", {}) };
	all[id] = { ...(all[id] ?? {}), model };
	await cfg().update("providers", all, vscode.ConfigurationTarget.Global);
	updateStatusBar();
}

/** Lista os modelos do próprio provedor (sem nomes fixos) e grava a escolha. */
async function selectApiModel(id: providers.ApiProviderId): Promise<string | undefined> {
	const t = resolveTarget(id);
	let key = await secrets.get(secretKey(id));
	if (t.needsKey && !key) {
		key = await setApiKey(id);
		if (!key) return undefined;
	}

	let ids: string[] = [];
	try {
		ids = await vscode.window.withProgress({ location: vscode.ProgressLocation.Notification, title: `CodeLens AI · listando modelos de ${t.label}…` }, () =>
			providers.listModels({ protocol: t.protocol, baseUrl: t.baseUrl, apiKey: key }, { timeoutMs: 20000 })
		);
	} catch (err) {
		log(`listModels ${id}: ${describe(err)}`);
		vscode.window.showWarningMessage(`CodeLens AI: não consegui listar os modelos (${describe(err)}). Digite o nome do modelo.`);
	}

	const MANUAL = "$(edit) Digitar o nome do modelo…";
	const picked = await vscode.window.showQuickPick([MANUAL, ...ids], {
		placeHolder: `Modelo de ${t.label}`,
		matchOnDescription: true,
	});
	if (!picked) return undefined;
	const model = picked === MANUAL ? (await vscode.window.showInputBox({ prompt: `Nome do modelo em ${t.label}`, ignoreFocusOut: true }))?.trim() : picked;
	if (!model) return undefined;
	await saveProviderModel(id, model);
	return model;
}

// Explicações (destino padrão: painel Output; opcional: Markdown ao lado)
async function openExplanation() {
	if (cfg().get<string>("explanationTarget", "output") === "markdown") {
		try {
			await vscode.commands.executeCommand("markdown.showPreviewToSide", EXPL_URI);
		} catch {
			const d = await vscode.workspace.openTextDocument(EXPL_URI);
			await vscode.window.showTextDocument(d, { viewColumn: vscode.ViewColumn.Beside, preserveFocus: true });
		}
	} else {
		expl.show(true);
	}
}

function showExplanation(job: Job, label: string, text: string, force = false) {
	let target = cfg().get<string>("explanationTarget", "output");
	if (target === "off" && force) target = "output";
	if (target === "off" || !text.trim()) return;

	const header = `${job.action.title} · ${job.name} · ${label}`;
	if (target === "markdown") {
		explMarkdown = `# ${header}\n\n${text.trim()}\n`;
		explChanged.fire(EXPL_URI);
	} else {
		expl.appendLine(`── ${new Date().toLocaleTimeString()} · ${header} ──`);
		expl.appendLine(text.trim());
		expl.appendLine("");
	}
	if (force || cfg().get<boolean>("explanationAutoOpen", false)) {
		void openExplanation();
		return;
	}
	void vscode.window.showInformationMessage(`${job.action.title}: explicação disponível.`, "Ver explicação").then((c) => {
		if (c) void openExplanation();
	});
}

async function reportApiError(job: Job, id: providers.ApiProviderId, err: unknown) {
	const code = err instanceof providers.ProviderError ? err.code : "http";
	const msg = describe(err);
	log(`falha API ${id} (${code}): ${msg}`);
	const buttons: string[] = [];
	if (code === "auth") buttons.push("Definir chave de API");
	if (code === "model") buttons.push("Escolher modelo");
	if (code === "quota") buttons.push("Trocar provedor");
	buttons.push("Ver log");
	const choice = await vscode.window.showErrorMessage(`CodeLens AI · ${PROVIDER_LABEL[id]}: ${msg}`, ...buttons);
	if (choice === "Definir chave de API") {
		if (await setApiKey(id)) await runApi(job, id);
	} else if (choice === "Escolher modelo") {
		if (await selectApiModel(id)) await runApi({ ...job, action: { ...job.action, model: undefined } }, id);
	} else if (choice === "Trocar provedor") {
		if (await selectProvider()) await dispatch(job);
	} else if (choice === "Ver log") out.show();
}

async function runApi(job: Job, id: providers.ApiProviderId) {
	const t = resolveTarget(id, job.action);
	const p = await prepare(job, { api: true });
	if (!p) return;

	let model = t.model;
	if (!model) {
		model = (await selectApiModel(id)) ?? "";
		if (!model) return;
	}
	let key = await secrets.get(secretKey(id));
	if (t.needsKey && !key) {
		key = await setApiKey(id);
		if (!key) return;
	}

	const kind = p.type;
	if (kind === "newFile" && !state.get("apiTestsNoticeShown")) {
		await state.update("apiTestsNoticeShown", true);
		void vscode.window.showInformationMessage(
			'CodeLens AI: pela API, "Testes" gera o arquivo de testes sem enxergar o resto do projeto nem rodar a suíte. Para o fluxo completo, use o provedor GitHub Copilot com o chat em modo Agent.'
		);
	}

	const wantExplanation = kind === "replace" && cfg().get<string>("explanationTarget", "output") !== "off";
	const prompt = kind === "explain" ? p.basePrompt : `${p.basePrompt}\n\n${formatHint(kind, wantExplanation)}`;
	const label = `${t.label} · ${model}`;
	p.source = label;
	log(`API ${id}/${model}: ${job.action.id} em ${job.name}`);

	let text: string;
	try {
		text = await vscode.window.withProgress(
			{
				location: vscode.ProgressLocation.Notification,
				title: `CodeLens AI · ${job.action.title} · ${job.name} (${label})…`,
				cancellable: true,
			},
			(_p, token) => {
				const ctrl = new AbortController();
				token.onCancellationRequested(() => ctrl.abort());
				return providers.generate({ protocol: t.protocol, baseUrl: t.baseUrl, apiKey: key, model, maxTokens: cfg().get<number>("maxTokens", 4096) }, prompt, {
					signal: ctrl.signal,
					timeoutMs: timeoutFor(id),
				});
			}
		);
	} catch (err) {
		if (err instanceof providers.ProviderError && err.code === "cancelled") return;
		await reportApiError(job, id, err);
		return;
	}

	if (kind === "explain") {
		showExplanation(job, label, text, true);
		return;
	}

	const { code, explanation } = kind === "replace" ? splitAnswer(text) : { code: extractCode(text), explanation: "" };
	if (!code.trim()) {
		vscode.window.showWarningMessage("CodeLens AI: o modelo não devolveu código.");
		return;
	}
	const outcome = await deliver(p, code);
	if (outcome === "applied" && explanation) showExplanation(job, label, explanation);
}

// ───────────────────────── Mensagem de commit ─────────────────────────

interface GitChange {
	uri: vscode.Uri;
	originalUri?: vscode.Uri;
	/** Enum Status da API do Git (1 = novo no índice, 2/6 = removido, 3 = renomeado, 7 = não rastreado…). */
	status?: number;
}
interface GitRepository {
	rootUri: vscode.Uri;
	inputBox: { value: string };
	state: {
		indexChanges: GitChange[];
		workingTreeChanges: GitChange[];
		untrackedChanges?: GitChange[];
		mergeChanges?: GitChange[];
		rebaseCommit?: unknown;
		HEAD?: { name?: string };
	};
	status?(): Promise<void>;
	diff(cached?: boolean): Promise<string>;
	log(options?: { maxEntries?: number }): Promise<{ message: string }[]>;
}
interface GitApi {
	git?: { path: string };
	repositories: GitRepository[];
	getRepository(uri: vscode.Uri): GitRepository | null;
}

async function getGitApi(): Promise<GitApi | undefined> {
	const ext = vscode.extensions.getExtension<{ getAPI(version: 1): GitApi }>("vscode.git");
	if (!ext) return undefined;
	try {
		const exports = ext.isActive ? ext.exports : await ext.activate();
		return exports.getAPI(1);
	} catch {
		return undefined; // extensão Git desativada
	}
}

/** Descobre o repositório: argumento do botão do SCM, editor ativo, único repositório ou uma lista para escolher. */
async function resolveRepository(git: GitApi, arg: unknown): Promise<GitRepository | undefined> {
	const a = arg as { rootUri?: vscode.Uri; resourceStates?: { resourceUri?: vscode.Uri }[] } | undefined;
	// Campo de mensagem: Uri/rootUri. Título do SCM: SourceControl (rootUri). Grupo Changes/Staged: resourceStates.
	const root = arg instanceof vscode.Uri ? arg : (a?.rootUri ?? a?.resourceStates?.[0]?.resourceUri);
	if (root) {
		const r = git.getRepository(root) ?? git.repositories.find((x) => x.rootUri.fsPath === root.fsPath);
		if (r) return r;
	}
	const active = vscode.window.activeTextEditor?.document.uri;
	if (active) {
		const r = git.getRepository(active);
		if (r) return r;
	}
	if (git.repositories.length === 1) return git.repositories[0];
	const pick = await vscode.window.showQuickPick(
		git.repositories.map((r) => ({ label: vscode.workspace.asRelativePath(r.rootUri, true), repo: r })),
		{ placeHolder: "Repositório para gerar a mensagem de commit" }
	);
	return pick?.repo;
}

/** Texto único (sem aplicar nada no código), usando o provedor configurado ou o específico do commit. */
async function completeText(
	prompt: string,
	title: string,
	override: { provider?: string; model?: string } = {},
	outer?: vscode.CancellationToken
): Promise<{ text: string; label: string } | undefined> {
	const choice = effectiveChoice(override.provider);

	if (choice === "copilot") {
		const text = await askModel(prompt, title, override.model || undefined, outer);
		return text === undefined ? undefined : { text, label: PROVIDER_LABEL.copilot };
	}

	const t = resolveTarget(choice, { model: override.model } as LensAction);
	let model = t.model;
	if (!model) {
		model = (await selectApiModel(choice)) ?? "";
		if (!model) return undefined;
	}
	let key = await secrets.get(secretKey(choice));
	if (t.needsKey && !key) {
		key = await setApiKey(choice);
		if (!key) return undefined;
	}
	log(`commit via ${choice}/${model}`);
	const call = (token: vscode.CancellationToken) => {
		const ctrl = new AbortController();
		if (token.isCancellationRequested) ctrl.abort();
		token.onCancellationRequested(() => ctrl.abort());
		return providers.generate({ protocol: t.protocol, baseUrl: t.baseUrl, apiKey: key, model, maxTokens: cfg().get<number>("maxTokens", 4096) }, prompt, {
			signal: ctrl.signal,
			timeoutMs: timeoutFor(choice),
		});
	};
	const text = outer
		? await call(outer)
		: await vscode.window.withProgress({ location: vscode.ProgressLocation.Notification, title: `${title} (${t.label} · ${model})`, cancellable: true }, (_p, token) =>
				call(token)
			);
	return { text, label: `${t.label} · ${model}` };
}

const COMMIT_TEMPLATE = `# Instruções de commit deste projeto

Estas regras são somadas às configurações do CodeLens AI e prevalecem sobre o estilo padrão.
O emoji e o idioma são controlados por \`codelensAi.commit.emoji\` e \`codelensAi.commit.language\`.

- Commits atômicos: uma mudança lógica coesa por commit; não misture refatoração, formatação e regra de negócio.
- Escopos permitidos: (liste aqui, por exemplo: api, ui, db, infra)
- Rodapés: "Refs: T-005" para tarefas e "Closes #142" para issues, quando existirem.
- Corpo em tópicos "- " com o porquê da mudança, apenas quando ajudar.
`;

async function loadCommitInstructions(repo: GitRepository): Promise<string> {
	const inline = cfg().get<string>("commit.instructions", "").trim();
	let fromFile = "";
	const rel = cfg().get<string>("commit.instructionsFile", "").trim();
	const unsafe = /^([a-zA-Z]:)?[\\/]/.test(rel) || rel.split(/[\\/]/).includes("..");
	if (rel && !unsafe && vscode.workspace.isTrusted) {
		try {
			const bytes = await vscode.workspace.fs.readFile(vscode.Uri.joinPath(repo.rootUri, ...rel.split(/[\\/]/)));
			fromFile = new TextDecoder().decode(bytes).slice(0, 8000).trim();
		} catch {
			/* arquivo opcional */
		}
	}
	return [inline, fromFile].filter(Boolean).join("\n\n");
}

const sleep = (ms: number, token: vscode.CancellationToken) =>
	new Promise<void>((resolve) => {
		let sub: vscode.Disposable | undefined;
		const t = setTimeout(done, ms);
		function done() {
			clearTimeout(t);
			sub?.dispose();
			resolve();
		}
		sub = token.onCancellationRequested(done);
	});

// ── Estado "gerando": o botão vira $(loading~spin) e passa a cancelar ──

let commitCts: vscode.CancellationTokenSource | undefined;

const setBusyContext = (busy: boolean) => vscode.commands.executeCommand("setContext", "codelensAi.commit.busy", busy);

/** Só uma geração de commit por vez; enquanto roda, o ícone do botão gira e o clique cancela. */
async function withCommitBusy<T>(fn: (token: vscode.CancellationToken) => Thenable<T>): Promise<T | undefined> {
	if (commitCts) {
		vscode.window.showInformationMessage("CodeLens AI: já há uma geração de commit em andamento. Clique no ícone girando para cancelar.");
		return undefined;
	}
	const cts = new vscode.CancellationTokenSource();
	commitCts = cts;
	await setBusyContext(true);
	try {
		return await fn(cts.token);
	} finally {
		commitCts = undefined;
		cts.dispose();
		await setBusyContext(false);
	}
}

function cancelCommit() {
	if (commitCts) {
		vscode.window.setStatusBarMessage("CodeLens AI: cancelando…", 3000);
		commitCts.cancel();
	}
}

/** Emoji: "on"/"off" valem sempre; "auto" liga só se o histórico já usa (e copia a posição). Respeita o antigo useEmoji se foi definido. */
function resolveEmoji(recent: string[]): { useEmoji: boolean; emojiPosition: commit.EmojiPosition } {
	const explicit = (key: string) => {
		const i = cfg().inspect(key);
		return i?.globalValue !== undefined || i?.workspaceValue !== undefined || i?.workspaceFolderValue !== undefined;
	};
	const position = cfg().get<commit.EmojiPosition>("commit.emojiPosition", "afterColon");
	let mode = cfg().get<string>("commit.emoji", "auto");
	if (!explicit("commit.emoji") && explicit("commit.useEmoji")) mode = cfg().get<boolean>("commit.useEmoji", true) ? "on" : "off";
	if (mode === "on") return { useEmoji: true, emojiPosition: position };
	if (mode === "off") return { useEmoji: false, emojiPosition: position };
	const d = commit.detectEmojiStyle(recent);
	return { useEmoji: d.use, emojiPosition: explicit("commit.emojiPosition") ? position : d.position };
}

interface RetryOutcome<T> {
	value?: T;
	text?: string;
	label: string;
	attempts: number;
}

/** Chama o modelo até `maxAttempts` vezes: falhas passageiras e respostas fora do formato contam como tentativa. */
async function completeWithRetry<T>(o: {
	prompt: string;
	title: string;
	override: { provider?: string; model?: string };
	parse: (text: string) => T | undefined;
	maxAttempts: number;
	progress: vscode.Progress<{ message?: string }>;
	token: vscode.CancellationToken;
	providerName: string;
}): Promise<RetryOutcome<T> | undefined> {
	const reminder = "\n\nSua resposta anterior não era um JSON válido. Responda SOMENTE com o objeto JSON.";
	let lastText: string | undefined;
	let label = o.providerName;
	let lastError: unknown;
	let malformed = false;

	for (let attempt = 1; attempt <= o.maxAttempts; attempt++) {
		if (o.token.isCancellationRequested) return undefined;
		o.progress.report({
			message: attempt === 1 ? `(${o.providerName})…` : `Tentativa ${attempt} de ${o.maxAttempts}${lastError ? ` · ${describe(lastError).slice(0, 70)}` : ""}…`,
		});
		try {
			const res = await completeText(malformed ? o.prompt + reminder : o.prompt, o.title, o.override, o.token);
			if (!res) return undefined;
			lastText = res.text;
			label = res.label;
			lastError = undefined;
			const value = o.parse(res.text);
			if (value !== undefined) return { value, text: res.text, label, attempts: attempt };
			malformed = true;
			lastError = new Error("resposta fora do formato");
			log(`commit: tentativa ${attempt}/${o.maxAttempts} sem JSON válido`);
		} catch (err) {
			if (o.token.isCancellationRequested) return undefined;
			lastError = err;
			malformed = false;
			log(`commit: tentativa ${attempt}/${o.maxAttempts} falhou: ${describe(err)}`);
			if (!providers.isTransientError(err) || attempt === o.maxAttempts) throw err;
			await sleep(1000 * attempt, o.token);
		}
	}
	if (lastText === undefined) throw lastError ?? new Error("sem resposta do modelo");
	return { text: lastText, label, attempts: o.maxAttempts };
}

interface CommitResult {
	message: string;
	label: string;
	breaking: boolean;
	attempts: number;
	malformed: boolean;
	atomicWarning?: string;
}

async function generateCommitMessage(arg?: unknown) {
	const git = await getGitApi();
	if (!git || !git.repositories.length) {
		vscode.window.showWarningMessage("CodeLens AI: não encontrei um repositório Git aberto (a extensão Git do VS Code precisa estar ativa).");
		return;
	}
	const repo = await resolveRepository(git, arg);
	if (!repo) return;

	// 1) O que será usado (perguntas ficam antes do aviso de progresso).
	const groupId = (arg as { id?: string } | undefined)?.id;
	const fromWorkingTree = groupId === "workingTree" || groupId === "untracked";
	const useStaged = repo.state.indexChanges.length > 0 && !fromWorkingTree;
	const untracked = useStaged ? [] : (repo.state.untrackedChanges ?? []).map((c) => vscode.workspace.asRelativePath(c.uri, false));
	if (!useStaged) {
		if (!repo.state.workingTreeChanges.length && !untracked.length) {
			vscode.window.showInformationMessage("CodeLens AI: não há alterações para commitar.");
			return;
		}
		if (!fromWorkingTree) {
			const ask = await vscode.window.showInformationMessage("Nada está preparado (staged). Gerar a mensagem a partir das alterações não preparadas?", "Gerar", "Cancelar");
			if (ask !== "Gerar") return;
		}
	}

	// 2) Provedor utilizável: se faltar algo (provedor, modelo, chave), configura tudo em sequência e segue.
	const override = { provider: cfg().get<string>("commit.provider", ""), model: cfg().get<string>("commit.model", "") };
	if (!(await readyOrChoose(effectiveChoice(override.provider)))) return;

	// 3) Geração: um único aviso de progresso, ícone girando e novas tentativas em falhas passageiras.
	const maxAttempts = Math.min(5, Math.max(1, cfg().get<number>("commit.maxAttempts", 3)));
	const providerName = PROVIDER_LABEL[effectiveChoice(override.provider)];

	let result: CommitResult | undefined;
	try {
		result = await withCommitBusy(() =>
			vscode.window.withProgress(
				{ location: vscode.ProgressLocation.Notification, title: "CodeLens AI · Gerando mensagem de commit", cancellable: true },
				async (progress, notifToken) => {
					const sub = notifToken.onCancellationRequested(() => commitCts?.cancel());
					const token = commitCts!.token;
					try {
						progress.report({ message: "Lendo as alterações…" });
						const diff = await repo.diff(useStaged);
						if (!diff.trim() && !untracked.length) {
							vscode.window.showInformationMessage("CodeLens AI: o diff está vazio.");
							return undefined;
						}
						const recentAll = (await repo.log({ maxEntries: 10 }).catch(() => [])).map((c) => c.message.split("\n")[0]);
						const style = resolveEmoji(recentAll);
						const prompt = commit.buildCommitPrompt({
							diff: commit.condenseDiff(diff, cfg().get<number>("commit.maxDiffChars", 24000)),
							extraFiles: untracked,
							branch: repo.state.HEAD?.name,
							recent: cfg().get<boolean>("commit.useRecentCommits", true) ? recentAll : [],
							language: cfg().get<commit.CommitLanguage>("commit.language", "pt-BR"),
							bodyMode: cfg().get<commit.BodyMode>("commit.body", "auto"),
							instructions: await loadCommitInstructions(repo),
						});
						log(
							`commit: ${repo.rootUri.fsPath} · ${useStaged ? "staged" : "não preparadas"} · diff ${diff.length} caracteres · ${providerName} · emoji ${style.useEmoji ? style.emojiPosition : "não"}`
						);

						const out = await completeWithRetry({
							prompt,
							title: "CodeLens AI · mensagem de commit",
							override,
							parse: commit.parseCommitJson,
							maxAttempts,
							progress,
							token,
							providerName,
						});
						if (!out) return undefined;
						const refs = commit.ticketFromBranch(repo.state.HEAD?.name);
						if (out.value) {
							return {
								message: commit.renderCommit(out.value, { ...style, refs }),
								label: out.label,
								breaking: out.value.breaking,
								attempts: out.attempts,
								malformed: false,
								atomicWarning: out.value.atomicWarning,
							};
						}
						return { message: commit.fallbackMessage(out.text ?? "", style.useEmoji), label: out.label, breaking: false, attempts: out.attempts, malformed: true };
					} finally {
						sub.dispose();
					}
				}
			)
		);
	} catch (err) {
		if (err instanceof providers.ProviderError && err.code === "cancelled") return;
		await reportCommitError(err, effectiveChoice(override.provider), () => generateCommitMessage(arg));
		return;
	}
	if (!result) return;

	if (!result.message.trim()) {
		vscode.window.showWarningMessage("CodeLens AI: o modelo devolveu uma mensagem vazia.");
		return;
	}
	if (result.malformed) {
		vscode.window.showWarningMessage("CodeLens AI: o modelo não devolveu o formato esperado; a mensagem pode não seguir o Conventional Commits. Revise antes de commitar.");
	}
	if (repo.inputBox.value.trim()) {
		const c = await vscode.window.showInformationMessage("Já existe uma mensagem no campo de commit. Substituir?", "Substituir", "Cancelar");
		if (c !== "Substituir") return;
	}
	repo.inputBox.value = result.message;
	vscode.window.setStatusBarMessage(
		`CodeLens AI: mensagem gerada (${result.label})${result.attempts > 1 ? ` · ${result.attempts} tentativas` : ""}${result.breaking ? " · breaking change detectada" : ""}.`,
		6000
	);
	if (result.atomicWarning) {
		void vscode.window
			.showInformationMessage(`CodeLens AI: estas alterações parecem misturar assuntos (${result.atomicWarning}). Quer dividir em commits atômicos?`, "Dividir em commits")
			.then((c) => (c ? splitCommits(arg) : undefined));
	}
}

/** Falhou mesmo depois das tentativas: oferece o conserto certo e, se for feito, repete sozinho. */
async function reportCommitError(err: unknown, choice: ProviderChoice, retry: () => Promise<void>) {
	const code = err instanceof providers.ProviderError ? err.code : undefined;
	const msg = describe(err);
	log(`falha ao gerar commit (${code ?? "erro"}): ${msg}`);
	const buttons = ["Tentar novamente"];
	if (code === "auth" && choice !== "copilot") buttons.push("Definir chave de API");
	if (code === "model" || (choice === "copilot" && isQuotaError(msg))) buttons.push("Escolher modelo");
	buttons.push("Escolher provedor de IA", "Ver log");
	const c = await vscode.window.showErrorMessage(`CodeLens AI: não consegui gerar o commit. ${msg}`, ...buttons);
	if (c === "Tentar novamente") await retry();
	else if (c === "Definir chave de API" && choice !== "copilot") {
		if (await setApiKey(choice)) await retry();
	} else if (c === "Escolher modelo") {
		if (await selectModel()) await retry();
	} else if (c === "Escolher provedor de IA") {
		if (await selectProvider()) await retry();
	} else if (c === "Ver log") out.show();
}

// ───────────────────────── Vários commits (etapa 2) ─────────────────────────

interface ChangedFile {
	path: string;
	status: string;
	untracked: boolean;
	uri: vscode.Uri;
	/** Caminhos a preparar (inclui o nome antigo em renomeações). */
	paths: string[];
}

interface PlanContext {
	repo: GitRepository;
	changed: ChangedFile[];
	gitPath: string;
}

const plans = new Map<string, PlanContext>();
const BINARY_EXT = /\.(png|jpe?g|gif|webp|ico|pdf|zip|gz|7z|woff2?|ttf|eot|mp[34]|exe|dll|so|bin)$/i;

const relPath = (repo: GitRepository, uri: vscode.Uri) =>
	uri.fsPath
		.slice(repo.rootUri.fsPath.length)
		.replace(/^[\\/]+/, "")
		.replace(/\\/g, "/");

function collectChanges(repo: GitRepository): ChangedFile[] {
	const map = new Map<string, ChangedFile>();
	const add = (c: GitChange, fromUntrackedGroup: boolean) => {
		const path = relPath(repo, c.uri);
		if (!path || map.has(path)) return;
		const st = c.status;
		const untracked = fromUntrackedGroup || st === 7;
		const renamed = st === 3 || st === 10;
		const status = untracked || st === 1 || st === 9 ? "novo" : st === 2 || st === 6 ? "removido" : renamed ? "renomeado" : "modificado";
		const paths = [path];
		if (renamed && c.originalUri) paths.push(relPath(repo, c.originalUri));
		map.set(path, { path, status, untracked, uri: c.uri, paths });
	};
	repo.state.indexChanges.forEach((c) => add(c, false));
	repo.state.workingTreeChanges.forEach((c) => add(c, false));
	(repo.state.untrackedChanges ?? []).forEach((c) => add(c, true));
	return [...map.values()];
}

/** Executa o git sem shell (sem injeção) e sem nunca pular os hooks. */
function gitExec(gitPath: string, cwd: string, args: string[]): Promise<string> {
	return new Promise((resolve, reject) => {
		execFile(gitPath, args, { cwd, maxBuffer: 20 * 1024 * 1024, env: { ...process.env, GIT_TERMINAL_PROMPT: "0" } }, (err, stdout, stderr) =>
			err ? reject(new Error((String(stderr) || String(stdout) || err.message).trim())) : resolve(String(stdout))
		);
	});
}

async function splitCommits(arg?: unknown) {
	const git = await getGitApi();
	if (!git || !git.repositories.length) {
		vscode.window.showWarningMessage("CodeLens AI: não encontrei um repositório Git aberto (a extensão Git do VS Code precisa estar ativa).");
		return;
	}
	const repo = await resolveRepository(git, arg);
	if (!repo) return;

	if ((repo.state.mergeChanges?.length ?? 0) > 0 || repo.state.rebaseCommit) {
		vscode.window.showWarningMessage("CodeLens AI: há um merge ou rebase em andamento. Conclua-o antes de dividir em commits.");
		return;
	}
	const all = collectChanges(repo);
	const secrets = all.filter((f) => commit.isSecretPath(f.path)).map((f) => f.path);
	const files = all.filter((f) => !commit.isSecretPath(f.path));
	if (!files.length) {
		vscode.window.showInformationMessage(
			secrets.length ? "CodeLens AI: só há arquivos que parecem segredos (.env, chaves…), que nunca são incluídos." : "CodeLens AI: não há alterações para commitar."
		);
		return;
	}
	if (files.length > 300) {
		vscode.window.showWarningMessage(`CodeLens AI: são ${files.length} arquivos alterados; divida em partes menores (prepare um subconjunto e gere a mensagem).`);
		return;
	}
	if (repo.state.indexChanges.length) {
		const c = await vscode.window.showWarningMessage(
			"Já existem arquivos preparados (staged). Para dividir em commits, a preparação será refeita grupo a grupo. Nenhuma alteração nos arquivos é perdida. Continuar?",
			{ modal: true },
			"Continuar"
		);
		if (c !== "Continuar") return;
	}

	const override = { provider: cfg().get<string>("commit.provider", ""), model: cfg().get<string>("commit.model", "") };
	if (!(await readyOrChoose(effectiveChoice(override.provider)))) return;

	const maxAttempts = Math.min(5, Math.max(1, cfg().get<number>("commit.maxAttempts", 3)));
	const providerName = PROVIDER_LABEL[effectiveChoice(override.provider)];
	const changedPaths = files.map((f) => f.path);

	let built: { content: string; commits: number } | undefined;
	try {
		built = await withCommitBusy(() =>
			vscode.window.withProgress(
				{ location: vscode.ProgressLocation.Notification, title: "CodeLens AI · dividindo em commits", cancellable: true },
				async (progress, notifToken) => {
					const sub = notifToken.onCancellationRequested(() => commitCts?.cancel());
					const token = commitCts!.token;
					try {
						progress.report({ message: "Lendo as alterações…" });
						const tracked = [await repo.diff(true), await repo.diff(false)].filter((d) => d.trim()).join("\n");
						const newFiles: { path: string; snippet: string }[] = [];
						let budget = 12000;
						for (const f of files.filter((f) => f.untracked && !BINARY_EXT.test(f.path)).slice(0, 30)) {
							if (budget <= 0) break;
							try {
								const text = new TextDecoder().decode((await vscode.workspace.fs.readFile(f.uri)).slice(0, 4000));
								if (text.includes("\u0000")) continue;
								const snippet = text.slice(0, Math.min(2000, budget));
								budget -= snippet.length;
								newFiles.push({ path: f.path, snippet });
							} catch {
								/* ignora arquivos ilegíveis */
							}
						}
						const recentAll = (await repo.log({ maxEntries: 10 }).catch(() => [])).map((c) => c.message.split("\n")[0]);
						const style = resolveEmoji(recentAll);
						const prompt = commit.buildPlanPrompt({
							files: files.map((f) => ({ path: f.path, status: f.status })),
							diff: commit.condenseDiff(tracked, cfg().get<number>("commit.maxDiffChars", 24000)),
							newFiles,
							branch: repo.state.HEAD?.name,
							recent: cfg().get<boolean>("commit.useRecentCommits", true) ? recentAll : [],
							language: cfg().get<commit.CommitLanguage>("commit.language", "pt-BR"),
							bodyMode: cfg().get<commit.BodyMode>("commit.body", "auto"),
							instructions: await loadCommitInstructions(repo),
							maxCommits: Math.min(20, Math.max(1, cfg().get<number>("commit.maxCommits", 8))),
						});
						log(`commit (vários): ${files.length} arquivos · diff ${tracked.length} caracteres · ${providerName}`);

						const out = await completeWithRetry({
							prompt,
							title: "CodeLens AI · divisão em commits",
							override,
							parse: (t: string) => commit.parsePlanJson(t, changedPaths),
							maxAttempts,
							progress,
							token,
							providerName,
						});
						if (!out) return undefined;
						if (!out.value) throw new Error("o modelo não devolveu um plano de commits válido");
						const refs = commit.ticketFromBranch(repo.state.HEAD?.name);
						const plan = out.value;
						const content = commit.renderPlanDoc(
							plan.commits.map((c) => ({ files: c.files, message: commit.renderCommit(c.data, { ...style, refs }) })),
							{ leftover: plan.leftover, secrets, unknown: plan.unknown }
						);
						return { content, commits: plan.commits.length };
					} finally {
						sub.dispose();
					}
				}
			)
		);
	} catch (err) {
		if (err instanceof providers.ProviderError && err.code === "cancelled") return;
		await reportCommitError(err, effectiveChoice(override.provider), () => splitCommits(arg));
		return;
	}
	if (!built) return;

	const doc = await vscode.workspace.openTextDocument({ language: "markdown", content: built.content });
	plans.set(doc.uri.toString(), { repo, changed: files, gitPath: git.git?.path || "git" });
	await vscode.window.showTextDocument(doc, { preview: false });
	vscode.window.setStatusBarMessage(
		`CodeLens AI: ${built.commits} commit${built.commits === 1 ? "" : "s"} proposto${built.commits === 1 ? "" : "s"}. Revise e use "Criar commits" no topo do arquivo.`,
		8000
	);
}

/** CodeLens "Criar N commits | Descartar" no topo do documento de revisão. */
class PlanLensProvider implements vscode.CodeLensProvider {
	provideCodeLenses(doc: vscode.TextDocument): vscode.CodeLens[] {
		if (!doc.getText().startsWith(commit.PLAN_MARK) || !plans.has(doc.uri.toString())) return [];
		const n = commit.parsePlanDoc(doc.getText()).commits.length;
		const at = new vscode.Range(0, 0, 0, 0);
		return [
			new vscode.CodeLens(at, { title: `$(check) Criar ${n} commit${n === 1 ? "" : "s"}`, command: "codelensAi.commit.applyPlan", arguments: [doc.uri] }),
			new vscode.CodeLens(at, { title: "$(close) Descartar", command: "codelensAi.commit.discardPlan", arguments: [doc.uri] }),
		];
	}
}

async function closePlanDocument(uri: vscode.Uri) {
	plans.delete(uri.toString());
	try {
		await vscode.window.showTextDocument(await vscode.workspace.openTextDocument(uri), { preview: false });
		await vscode.commands.executeCommand("workbench.action.revertAndCloseActiveEditor");
	} catch {
		/* o documento já foi fechado */
	}
}

async function discardPlan(uri: vscode.Uri) {
	await closePlanDocument(uri);
}

async function applyPlan(uri: vscode.Uri) {
	const ctx = plans.get(uri.toString());
	if (!ctx) {
		vscode.window.showWarningMessage("CodeLens AI: este plano não está mais ativo. Gere a divisão de novo.");
		return;
	}
	const doc = await vscode.workspace.openTextDocument(uri);
	const parsed = commit.parsePlanDoc(doc.getText());
	const errors = [
		...parsed.errors,
		...commit.validatePlanFiles(
			parsed.commits,
			ctx.changed.map((f) => f.path)
		),
	];
	if (!parsed.commits.length && !errors.length) errors.push("Não há nenhum commit no documento.");
	if (errors.length) {
		await vscode.window.showErrorMessage("CodeLens AI: corrija o plano antes de criar os commits.", { modal: true, detail: errors.slice(0, 5).join("\n") });
		return;
	}

	const n = parsed.commits.length;
	const confirm = await vscode.window.showWarningMessage(
		`Criar ${n} commit${n === 1 ? "" : "s"}?`,
		{
			modal: true,
			detail:
				parsed.commits.map((c, i) => `${i + 1}. ${c.message.split("\n")[0]} (${c.files.length} arquivo${c.files.length === 1 ? "" : "s"})`).join("\n") +
				"\n\nA preparação (staging) será refeita grupo a grupo. Nada é enviado (push) e os hooks do Git continuam valendo.",
		},
		"Criar commits"
	);
	if (confirm !== "Criar commits") return;

	const byPath = new Map(ctx.changed.map((f) => [f.path, f]));
	const cwd = ctx.repo.rootUri.fsPath;
	const git = (args: string[]) => gitExec(ctx.gitPath, cwd, args);
	const created: string[] = [];
	let headBefore: string | undefined;
	let failure: unknown;

	await withCommitBusy(() =>
		vscode.window.withProgress({ location: vscode.ProgressLocation.Notification, title: "CodeLens AI · criando commits" }, async (progress) => {
			try {
				headBefore = (await git(["rev-parse", "--verify", "-q", "HEAD"])).trim() || undefined;
			} catch {
				headBefore = undefined; // repositório sem commits
			}
			try {
				await git(["reset", "-q"]);
				for (let i = 0; i < n; i++) {
					const c = parsed.commits[i];
					const subject = c.message.split("\n")[0];
					progress.report({ message: `Commit ${i + 1} de ${n}: ${subject.slice(0, 60)}` });
					const paths = [...new Set(c.files.flatMap((f) => byPath.get(f)?.paths ?? [f]))];
					await git(["add", "-A", "--", ...paths]);
					await git(["commit", "-m", c.message]);
					created.push(subject);
					log(`commit ${i + 1}/${n} criado: ${subject}`);
				}
			} catch (err) {
				failure = err;
			}
		})
	);

	await ctx.repo.status?.();
	if (failure) {
		log(`falha ao criar commits: ${describe(failure)}`);
		const c = await vscode.window.showErrorMessage(
			`CodeLens AI: o commit ${created.length + 1} de ${n} falhou (${created.length} já criado${created.length === 1 ? "" : "s"}). ${describe(failure)}`,
			{ modal: true, detail: "As alterações restantes continuam no seu projeto, e você pode corrigir e gerar a divisão de novo." },
			"Ver log"
		);
		if (c === "Ver log") out.show();
		return;
	}

	let lastHead: string | undefined;
	try {
		lastHead = (await git(["rev-parse", "HEAD"])).trim();
	} catch {
		lastHead = undefined;
	}
	await closePlanDocument(uri);
	const canUndo = !!headBefore && !!lastHead;
	void vscode.window
		.showInformationMessage(`CodeLens AI: ${n} commit${n === 1 ? "" : "s"} criado${n === 1 ? "" : "s"}. Nada foi enviado (push).`, ...(canUndo ? ["Desfazer"] : []))
		.then(async (c) => {
			if (c !== "Desfazer" || !headBefore) return;
			try {
				if ((await git(["rev-parse", "HEAD"])).trim() !== lastHead) {
					vscode.window.showWarningMessage("CodeLens AI: o histórico mudou depois da criação, então não desfiz nada.");
					return;
				}
				await git(["reset", "--soft", headBefore]);
				await ctx.repo.status?.();
				vscode.window.setStatusBarMessage("CodeLens AI: commits desfeitos (as alterações voltaram para a área de preparação).", 6000);
			} catch (err) {
				vscode.window.showErrorMessage(`CodeLens AI: não consegui desfazer. ${describe(err)}`);
			}
		});
}

async function editCommitInstructions() {
	const rel = cfg().get<string>("commit.instructionsFile", ".codelens-ai/commit.md").trim() || ".codelens-ai/commit.md";
	const folder = vscode.workspace.workspaceFolders?.[0];
	if (!folder) {
		vscode.window.showWarningMessage("CodeLens AI: abra uma pasta para criar as instruções de commit do projeto.");
		return;
	}
	const parts = rel.split(/[\\/]/);
	const file = vscode.Uri.joinPath(folder.uri, ...parts);
	try {
		await vscode.workspace.fs.stat(file);
	} catch {
		await vscode.workspace.fs.createDirectory(vscode.Uri.joinPath(folder.uri, ...parts.slice(0, -1)));
		await vscode.workspace.fs.writeFile(file, new TextEncoder().encode(COMMIT_TEMPLATE));
	}
	await vscode.window.showTextDocument(await vscode.workspace.openTextDocument(file));
}

// ───────────────────────── Comandos ─────────────────────────

async function run(uri: vscode.Uri, sigLine: number, endLine: number, name: string, actionId: string) {
	const action = activeActions().find((a) => a.id === actionId);
	if (!action) {
		vscode.window.showWarningMessage(`CodeLens AI: ação "${actionId}" não encontrada.`);
		return;
	}
	let input: string | undefined;
	if (action.prompt.includes("{{input}}")) {
		input = await vscode.window.showInputBox({
			prompt: `${action.title}: o que você quer fazer em ${name}?`,
			placeHolder: "Ex.: extraia a validação para um método privado",
			ignoreFocusOut: true,
		});
		if (!input?.trim()) return;
	}
	await dispatch({ uri, sigLine, endLine, name, action, input, at: Date.now() });
}

/** Escolhe o caminho da ação (API, chat do Copilot ou direto). Também usado para repetir a ação depois de configurar o provedor. */
async function dispatch(job: Job) {
	const { action, uri, sigLine, endLine, name, input } = job;

	// Provedor por API: não há chat, então todas as ações rodam direto.
	const chosen = currentProvider(action);
	if (chosen !== "copilot") {
		await runApi(job, chosen);
		return;
	}

	if (action.type === "chat") {
		// Ação só de conversa: envia o prompt ao chat sem aplicar nada.
		const p = await vscode.workspace.openTextDocument(uri);
		const lines = splitLines(p.getText());
		const top = declarationTop(lines, sigLine);
		const code = dedent(lines.slice(top, endLine + 1).join("\n"));
		const prompt = action.prompt
			.replace(/\{\{code\}\}/g, code)
			.replace(/\{\{language\}\}/g, p.languageId)
			.replace(/\{\{file\}\}/g, vscode.workspace.asRelativePath(uri))
			.replace(/\{\{name\}\}/g, name)
			.replace(/\{\{input\}\}/g, input ?? "");
		await sendPlainChat(prompt);
		return;
	}

	if (viaOf(action) === "chat" && hasChatParticipant) await runViaChat(job);
	else await runDirect(job);
}

async function more(uri: vscode.Uri, sigLine: number, endLine: number, name: string) {
	const extra = activeActions().filter((a) => a.more);
	const choice = await vscode.window.showQuickPick(
		extra.map((a) => ({ label: a.title, id: a.id })),
		{ placeHolder: `Mais ações para ${name}` }
	);
	if (choice) await run(uri, sigLine, endLine, name, choice.id);
}

async function pick() {
	const editor = vscode.window.activeTextEditor;
	if (!editor) return;
	const doc = editor.document;

	const symbols = await vscode.commands.executeCommand<vscode.DocumentSymbol[]>("vscode.executeDocumentSymbolProvider", doc.uri);
	if (!symbols) return;

	let found: vscode.DocumentSymbol | undefined;
	const walk = (list: vscode.DocumentSymbol[]) => {
		for (const s of list) {
			if (s.range.contains(editor.selection.active)) {
				found = s;
				walk(s.children);
			}
		}
	};
	walk(symbols);
	if (!found) {
		vscode.window.showInformationMessage("CodeLens AI: nenhum símbolo sob o cursor.");
		return;
	}
	const sym: vscode.DocumentSymbol = found;

	const choice = await vscode.window.showQuickPick(
		activeActions().map((a) => ({ label: a.title, id: a.id })),
		{ placeHolder: `Ação para ${sym.name}` }
	);
	if (!choice) return;

	const lines = splitLines(doc.getText());
	const sig = signatureLine(lines, sym.range.start.line, sym.range.end.line, sym.selectionRange.start.line, identOf(sym.name));
	await run(doc.uri, sig, sym.range.end.line, sym.name, choice.id);
}

async function selectModel(): Promise<boolean> {
	const chosen = currentProvider();
	if (chosen !== "copilot") return !!(await selectApiModel(chosen));
	if (!lmAvailable()) {
		vscode.window.showWarningMessage("CodeLens AI: este IDE não expõe a API de modelos do VS Code. Escolha um provedor por API.");
		return false;
	}
	const models = await vscode.lm.selectChatModels({});
	if (!models.length) {
		vscode.window.showWarningMessage("CodeLens AI: nenhum modelo disponível. Verifique o GitHub Copilot.");
		return false;
	}
	const items = [
		{ label: "$(sparkle) Automático", description: "último modelo usado no chat do CodeLens AI", detail: undefined as string | undefined, id: "" },
		...models.map((m) => ({ label: m.name, description: `${m.vendor} · ${m.family}`, detail: m.id as string | undefined, id: m.id })),
	];
	const choice = await vscode.window.showQuickPick(items, {
		placeHolder: "Modelo das ações diretas (Documentar). Ações via chat usam o modelo selecionado no chat.",
		matchOnDescription: true,
	});
	if (!choice) return false;
	await cfg().update("modelId", choice.id, vscode.ConfigurationTarget.Global);
	return true;
}

/** Traz para codelensAi.* as configurações personalizadas de versões antigas (cleanLens.*). */
async function migrateOldSettings(context: vscode.ExtensionContext) {
	if (context.globalState.get("migratedFromCleanLens")) return;
	try {
		const old = vscode.workspace.getConfiguration("cleanLens");
		for (const k of ["enabled", "chatCommand", "symbolKinds", "languages", "minLines", "actions", "modelId", "fallbackToChat", "applyMode"]) {
			const v = old.inspect(k)?.globalValue;
			if (v === undefined || cfg().inspect(k)?.globalValue !== undefined) continue;
			if (k === "applyMode" && v === "chat") continue;
			await cfg().update(k, v, vscode.ConfigurationTarget.Global);
		}
	} catch {
		/* migração é best-effort */
	}
	await context.globalState.update("migratedFromCleanLens", true);
}

export function activate(context: vscode.ExtensionContext) {
	state = context.globalState;
	void setBusyContext(false);
	secrets = context.secrets;
	expl = vscode.window.createOutputChannel("CodeLens AI · Explicações");
	statusItem = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Right, 90);
	statusItem.command = "codelensAi.selectProvider";
	context.subscriptions.push(expl, statusItem);
	updateStatusBar();
	out = vscode.window.createOutputChannel("CodeLens AI");
	context.subscriptions.push(out);
	const provider = new CodeLensAiProvider();
	void migrateOldSettings(context);

	const chatApi = (vscode as unknown as { chat?: { createChatParticipant?: typeof vscode.chat.createChatParticipant } }).chat;
	if (chatApi?.createChatParticipant) {
		hasChatParticipant = true;
		context.subscriptions.push(chatApi.createChatParticipant("codelens-ai.assistant", chatHandler));
	} else {
		log('API de chat do VS Code indisponível: ações "via chat" rodam direto.');
	}

	context.subscriptions.push(
		// Seletor '*' tem pontuação menor que o de uma linguagem específica; assim os botões ficam
		// DEPOIS do contador de referências do servidor de linguagem. O filtro de linguagem é feito
		// dentro do provider (codelensAi.languages).
		vscode.languages.registerCodeLensProvider("*", provider),
		vscode.workspace.registerTextDocumentContentProvider("codelens-ai", new ProposalProvider()),
		vscode.workspace.registerTextDocumentContentProvider("codelens-ai-expl", new ExplanationProvider()),
		vscode.commands.registerCommand("codelensAi.run", run),
		vscode.commands.registerCommand("codelensAi.more", more),
		vscode.commands.registerCommand("codelensAi.pick", pick),
		vscode.commands.registerCommand("codelensAi.selectModel", selectModel),
		vscode.commands.registerCommand("codelensAi.selectProvider", selectProvider),
		vscode.commands.registerCommand("codelensAi.commit.generate", generateCommitMessage),
		vscode.commands.registerCommand("codelensAi.commit.editInstructions", editCommitInstructions),
		vscode.commands.registerCommand("codelensAi.commit.cancel", cancelCommit),
		vscode.commands.registerCommand("codelensAi.commit.splitAll", splitCommits),
		vscode.commands.registerCommand("codelensAi.commit.applyPlan", applyPlan),
		vscode.commands.registerCommand("codelensAi.commit.discardPlan", discardPlan),
		vscode.languages.registerCodeLensProvider({ scheme: "untitled", language: "markdown" }, new PlanLensProvider()),
		vscode.commands.registerCommand("codelensAi.setApiKey", () => setApiKey()),
		vscode.commands.registerCommand("codelensAi.clearApiKey", clearApiKey),
		vscode.workspace.onDidChangeConfiguration((e) => {
			if (e.affectsConfiguration(SECTION)) {
				provider.refresh();
				updateStatusBar();
			}
		})
	);
}

export function deactivate() {}
