import * as vscode from "vscode";
import * as commit from "../commands/commit";
import { cfg, effectiveChoice, fallbackChoice, PROVIDER_LABEL } from "../core/config";
import { describe, getRuntime, log } from "../core/runtime";
import type { ProviderChoice } from "../core/types";
import { askModel, selectCopilotModel } from "../execution/copilot";
import { executeApiGeneration, readyOrChoose, selectApiModel, selectProvider, setApiKey } from "../execution/providers-ui";
import { isQuotaError } from "../utils/prompt";
import * as providers from "../utils/providers";
import { acquireRepository, type GitRepository } from "./client";
import { getCommitHistory, saveCommitHistory } from "./commit-history";

const COMMIT_TEMPLATE = `# Instruções de commit deste projeto

Estas regras são somadas às configurações do CodeLens AI e prevalecem sobre o estilo padrão.
O emoji e o idioma são controlados por \`codelensAi.commit.emoji\` e \`codelensAi.commit.language\`.

**Commits atômicos**: uma mudança lógica coesa por commit. Não misture refatoração, formatação e regra de negócio no mesmo commit; isso impede cherry-pick e rollback seguros.

**Conventional Commits** (quando o projeto os usa): \`tipo(escopo opcional): descrição no imperativo\` com assunto de até ~72 caracteres.

- Tipos: \`feat\`, \`fix\`, \`docs\`, \`style\`, \`refactor\`, \`perf\`, \`test\`, \`build\`, \`ci\`, \`chore\`, \`revert\`.
- Quebra de contrato: \`!\` após o tipo (\`feat(api)!:\`) ou rodapé \`BREAKING CHANGE:\`.
- Rodapés: "Refs: T-NNN" para tarefas e "Closes #142" para issues, quando existirem.
- Corpo em tópicos "- " com o porquê da mudança, apenas quando ajudar.

Exemplo:
\`\`\`text
feat(billing): verifica assinatura do webhook

- Valida HMAC-SHA256 com comparação em tempo constante
- Tolera 5 minutos de diferença de relógio contra replay
- Inclui testes para assinatura inválida

Refs: T-005
Closes #142
\`\`\`
`;

let commitCts: vscode.CancellationTokenSource | undefined;

export const setBusyContext = (busy: boolean) => vscode.commands.executeCommand("setContext", "codelensAi.commit.busy", busy);

/** Só uma geração de commit por vez; enquanto roda, o ícone do botão gira e o clique cancela. */
export async function withCommitBusy<T>(fn: (token: vscode.CancellationToken) => Thenable<T>): Promise<T | undefined> {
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

/** Executa uma tarefa de commit sob `withCommitBusy` e `withProgress`, propagando cancelamento dos dois lados. */
export async function runCommitTask<T>(
	title: string,
	cancellable: boolean,
	fn: (progress: vscode.Progress<{ message?: string }>, token: vscode.CancellationToken) => Promise<T>
): Promise<T | undefined> {
	return withCommitBusy((busyToken) =>
		vscode.window.withProgress({ location: vscode.ProgressLocation.Notification, title, cancellable }, async (progress, notifToken) => {
			const sub = notifToken.onCancellationRequested(() => commitCts?.cancel());
			try {
				return await fn(progress, busyToken);
			} finally {
				sub.dispose();
			}
		})
	);
}

export function cancelCommit(): void {
	if (commitCts) {
		vscode.window.setStatusBarMessage("CodeLens AI: cancelando…", 3000);
		commitCts.cancel();
	}
}

async function callProviderText(
	choice: ProviderChoice,
	prompt: string,
	title: string,
	model?: string,
	outer?: vscode.CancellationToken
): Promise<{ text: string; label: string } | undefined> {
	if (choice === "copilot") {
		const text = await askModel(prompt, title, model || undefined, outer);
		return text === undefined ? undefined : { text, label: PROVIDER_LABEL.copilot };
	}
	return executeApiGeneration(choice, prompt, {
		modelOverride: model,
		title,
		outerToken: outer,
		logContext: "commit",
	});
}

/** Texto único (sem aplicar nada no código), usando o provedor configurado ou o fallback automático se elegível. */
export async function completeText(
	prompt: string,
	title: string,
	override: { provider?: string; model?: string } = {},
	outer?: vscode.CancellationToken
): Promise<{ text: string; label: string } | undefined> {
	const choice = effectiveChoice(override.provider);
	try {
		return await callProviderText(choice, prompt, title, override.model, outer);
	} catch (err) {
		if (outer?.isCancellationRequested || !providers.isFallbackEligibleError(err)) throw err;
		const fb = fallbackChoice();
		if (!fb || (fb.provider === choice && (!fb.model || fb.model === override.model))) throw err;
		log(`commit: alternando de ${PROVIDER_LABEL[choice]} para fallback ${PROVIDER_LABEL[fb.provider]}${fb.model ? ` (${fb.model})` : ""} após erro: ${describe(err)}`);
		return callProviderText(fb.provider, prompt, title, fb.model, outer);
	}
}

export async function loadCommitInstructions(repo: GitRepository): Promise<string> {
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

/** Emoji: "on"/"off" valem sempre; "auto" liga só se o histórico já usa (e copia a posição). Respeita o antigo useEmoji se foi definido. */
export function resolveEmoji(recent: string[]): { useEmoji: boolean; emojiPosition: commit.EmojiPosition } {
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

export interface RetryOutcome<T> {
	value?: T;
	text?: string;
	label: string;
	attempts: number;
}

/** Chama o modelo até `maxAttempts` vezes: falhas passageiras e respostas fora do formato contam como tentativa. */
export async function completeWithRetry<T>(o: {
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
			message:
				attempt === 1
					? `(${o.providerName}) · tentativa 1/${o.maxAttempts}…`
					: `Tentativa ${attempt}/${o.maxAttempts}${lastError ? ` · ${describe(lastError).slice(0, 70)}` : ""}…`,
		});
		const startedAt = Date.now();
		try {
			const res = await completeText(malformed ? o.prompt + reminder : o.prompt, o.title, o.override, o.token);
			const elapsedMs = Date.now() - startedAt;
			if (!res) return undefined;
			lastText = res.text;
			label = res.label;
			lastError = undefined;
			const value = o.parse(res.text);
			if (value !== undefined) {
				log(`commit: tentativa ${attempt}/${o.maxAttempts} concluída em ${elapsedMs} ms (${res.label})`);
				return { value, text: res.text, label, attempts: attempt };
			}
			malformed = true;
			lastError = new Error("resposta fora do formato");
			log(`commit: tentativa ${attempt}/${o.maxAttempts} sem JSON válido (${elapsedMs} ms)`);
		} catch (err) {
			const elapsedMs = Date.now() - startedAt;
			if (o.token.isCancellationRequested) return undefined;
			lastError = err;
			malformed = false;
			log(`commit: tentativa ${attempt}/${o.maxAttempts} falhou em ${elapsedMs} ms: ${describe(err)}`);
			if (!providers.isTransientError(err) || attempt === o.maxAttempts) throw err;
			await sleep(1000 * attempt, o.token);
		}
	}
	if (lastText === undefined) throw lastError ?? new Error("sem resposta do modelo");
	return { text: lastText, label, attempts: o.maxAttempts };
}

/** Falhou mesmo depois das tentativas: oferece o conserto certo e, se for feito, repete sozinho. */
export async function reportCommitError(err: unknown, choice: ProviderChoice, retry: () => Promise<void>): Promise<void> {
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
		const changed = choice === "copilot" ? await selectCopilotModel() : !!(await selectApiModel(choice));
		if (changed) await retry();
	} else if (c === "Escolher provedor de IA") {
		if (await selectProvider()) await retry();
	} else if (c === "Ver log") {
		getRuntime().out.show();
	}
}

interface CommitResult {
	message: string;
	label: string;
	breaking: boolean;
	attempts: number;
	malformed: boolean;
	atomicWarning?: string;
}

export async function generateCommitMessage(arg: unknown, onSplitCommits: (a?: unknown) => Promise<void>): Promise<void> {
	const acquired = await acquireRepository(arg);
	if (!acquired) return;
	const { repo } = acquired;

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

	const override = { provider: cfg().get<string>("commit.provider", ""), model: cfg().get<string>("commit.model", "") };
	if (!(await readyOrChoose(effectiveChoice(override.provider)))) return;

	const maxAttempts = Math.min(5, Math.max(1, cfg().get<number>("commit.maxAttempts", 3)));
	const providerName = PROVIDER_LABEL[effectiveChoice(override.provider)];

	let result: CommitResult | undefined;
	try {
		result = await runCommitTask("CodeLens AI · Gerando mensagem de commit", true, async (progress, token) => {
			progress.report({ message: "Lendo as alterações…" });
			const prepStart = Date.now();
			const [diff, recentLog, instructions] = await Promise.all([repo.diff(useStaged), repo.log({ maxEntries: 10 }).catch(() => []), loadCommitInstructions(repo)]);
			const prepMs = Date.now() - prepStart;
			if (!diff.trim() && !untracked.length) {
				vscode.window.showInformationMessage("CodeLens AI: o diff está vazio.");
				return undefined;
			}
			const recentAll = recentLog.map((c) => c.message.split("\n")[0]);
			const style = resolveEmoji(recentAll);
			const prompt = commit.buildCommitPrompt({
				diff: commit.condenseDiff(diff, cfg().get<number>("commit.maxDiffChars", 12000)),
				extraFiles: untracked,
				branch: repo.state.HEAD?.name,
				recent: cfg().get<boolean>("commit.useRecentCommits", true) ? recentAll : [],
				language: cfg().get<commit.CommitLanguage>("commit.language", "pt-BR"),
				bodyMode: cfg().get<commit.BodyMode>("commit.body", "auto"),
				instructions,
			});
			log(
				`commit: ${repo.rootUri.fsPath} · ${useStaged ? "staged" : "não preparadas"} · diff ${diff.length} caracteres · preparo ${prepMs} ms · ${providerName} · emoji ${style.useEmoji ? style.emojiPosition : "não"}`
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
			return {
				message: commit.fallbackMessage(out.text ?? "", style.useEmoji),
				label: out.label,
				breaking: false,
				attempts: out.attempts,
				malformed: true,
			};
		});
	} catch (err) {
		if (err instanceof providers.ProviderError && err.code === "cancelled") return;
		await reportCommitError(err, effectiveChoice(override.provider), () => generateCommitMessage(arg, onSplitCommits));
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
	await saveCommitHistory(getRuntime().state, repo.rootUri.fsPath, {
		message: result.message,
		label: result.label,
		createdAt: Date.now(),
	});
	vscode.window.setStatusBarMessage(
		`CodeLens AI: mensagem gerada (${result.label})${result.attempts > 1 ? ` · ${result.attempts} tentativas` : ""}${result.breaking ? " · breaking change detectada" : ""}.`,
		6000
	);
	if (result.atomicWarning) {
		void vscode.window
			.showInformationMessage(`CodeLens AI: estas alterações parecem misturar assuntos (${result.atomicWarning}). Quer dividir em commits atômicos?`, "Dividir em commits")
			.then((c) => {
				if (!c) return;
				void onSplitCommits(arg).catch((err) => {
					log(`falha ao iniciar divisão de commits: ${describe(err)}`);
					void vscode.window.showErrorMessage(`CodeLens AI: não consegui dividir em commits. ${describe(err)}`);
				});
			});
	}
}

export async function editCommitInstructions(): Promise<void> {
	const rel = cfg().get<string>("commit.instructionsFile", ".codelensAi/commit.md").trim() || ".codelensAi/commit.md";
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

export async function restoreCommitMessage(arg?: unknown): Promise<void> {
	const acquired = await acquireRepository(arg);
	if (!acquired) return;
	const { repo } = acquired;

	const history = getCommitHistory(getRuntime().state, repo.rootUri.fsPath);
	if (!history.length) {
		vscode.window.showInformationMessage("CodeLens AI: não há mensagens de commit no histórico deste repositório.");
		return;
	}

	const picked = await vscode.window.showQuickPick(
		history.map((entry) => {
			const [subject, ...rest] = entry.message.split("\n");
			const detail = rest.join(" ").trim();
			return {
				label: subject,
				description: `${entry.label} · ${new Date(entry.createdAt).toLocaleString()}`,
				detail: detail ? detail.slice(0, 120) : undefined,
				entry,
			};
		}),
		{ placeHolder: "Escolha uma mensagem anterior para restaurar no campo de commit", matchOnDescription: true, matchOnDetail: true }
	);
	if (!picked) return;

	if (repo.inputBox.value.trim()) {
		const c = await vscode.window.showInformationMessage("Já existe uma mensagem no campo de commit. Substituir?", "Substituir", "Cancelar");
		if (c !== "Substituir") return;
	}
	repo.inputBox.value = picked.entry.message;
	vscode.window.setStatusBarMessage(`CodeLens AI: mensagem restaurada do histórico (${picked.entry.label}).`, 5000);
}
