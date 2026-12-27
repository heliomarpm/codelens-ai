import * as vscode from "vscode";
import { cfg } from "../core/config";
import { describe, getRuntime, lmAvailable, log } from "../core/runtime";
import type { ActionType, Job, Outcome } from "../core/types";
import { formatHint, isQuotaError } from "../utils/prompt";
import { ProviderError } from "../utils/providers";
import { extractCode, splitAnswer } from "../utils/text";
import { deliver, prepare } from "./editor";
import { selectProvider } from "./providers-ui";

interface ModelChoice {
	model?: vscode.LanguageModelChat;
	cancelled?: boolean;
}

let lastModelLabel = "";
let pending: Job | undefined;

async function chooseModel(models: vscode.LanguageModelChat[], placeholder: string): Promise<vscode.LanguageModelChat | undefined> {
	const items = models.map((m) => ({ label: m.name, description: `${m.vendor} · ${m.family}`, detail: m.id, model: m }));
	return (await vscode.window.showQuickPick(items, { placeHolder: placeholder, matchOnDescription: true }))?.model;
}

async function pickModel(preferId?: string): Promise<ModelChoice> {
	if (!lmAvailable()) return {};
	const { state } = getRuntime();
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

export async function askModel(prompt: string, title: string, preferId?: string, outer?: vscode.CancellationToken): Promise<string | undefined> {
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
		const configured = cfg().get<number>("timeoutSeconds", 0);
		const timeoutMs = (configured > 0 ? configured : 120) * 1000;
		const inner = new vscode.CancellationTokenSource();
		let timedOut = false;
		const timer = setTimeout(() => {
			timedOut = true;
			inner.cancel();
		}, timeoutMs);
		const sub = token.onCancellationRequested(() => inner.cancel());
		try {
			const response = await model.sendRequest([vscode.LanguageModelChatMessage.User(prompt)], {}, inner.token);
			let text = "";
			for await (const chunk of response.text) text += chunk;
			if (timedOut) throw new ProviderError(`Tempo limite excedido (${Math.round(timeoutMs / 1000)} s) sem resposta do Copilot.`, "timeout");
			return token.isCancellationRequested ? undefined : text;
		} catch (err) {
			if (timedOut) throw new ProviderError(`Tempo limite excedido (${Math.round(timeoutMs / 1000)} s) sem resposta do Copilot.`, "timeout");
			throw err;
		} finally {
			clearTimeout(timer);
			sub.dispose();
			inner.dispose();
		}
	};
	if (outer) return send(outer);
	return vscode.window.withProgress({ location: vscode.ProgressLocation.Notification, title, cancellable: true }, (_p, token) => send(token));
}

export async function selectCopilotModel(): Promise<boolean> {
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

export async function sendPlainChat(prompt: string): Promise<void> {
	const chatCommand = cfg().get<string>("chatCommand", "workbench.action.chat.open");
	try {
		await vscode.commands.executeCommand(chatCommand, { query: prompt });
	} catch {
		await vscode.env.clipboard.writeText(prompt);
		vscode.window.showWarningMessage(`CodeLens AI: não consegui abrir o chat (${chatCommand}). O prompt foi copiado para a área de transferência.`);
	}
}

export async function runDirect(job: Job, onRetry: (j: Job) => Promise<void>, retried = false): Promise<void> {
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
			if (c && (await selectProvider())) await onRetry(job);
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
			if ((await selectCopilotModel()) && !retried) await runDirect(job, onRetry, true);
		} else if (choice === "Abrir no chat") await sendPlainChat(p.basePrompt);
		else if (choice === "Ver log") getRuntime().out.show();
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

export async function runViaChat(job: Job, onRetry: (j: Job) => Promise<void>): Promise<void> {
	pending = job;
	try {
		// mode "ask": participantes (@) não existem no modo Agent.
		await vscode.commands.executeCommand("workbench.action.chat.open", {
			query: `@codelens ${job.action.title}: ${job.name}`,
			mode: "ask",
		});
	} catch {
		pending = undefined;
		await runDirect(job, onRetry);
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

export const chatHandler: vscode.ChatRequestHandler = async (request, _ctx, stream, token) => {
	const job = pending && Date.now() - pending.at < 120000 ? pending : undefined;
	pending = undefined;
	if (!job) {
		stream.markdown("Clique em uma ação do CodeLens acima de uma função ou classe para começar.");
		return {};
	}

	try {
		const p = await prepare(job);
		if (!p) return {};
		await getRuntime().state.update("lastChatModelId", request.model.id);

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
