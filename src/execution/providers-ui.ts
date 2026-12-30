import * as vscode from "vscode";
import { API_IDS, cfg, currentProvider, fallbackChoice, PROVIDER_LABEL, providerSettings, resolveTarget, secretKey, timeoutFor } from "../core/config";
import { describe, getRuntime, lmAvailable, log } from "../core/runtime";
import type { Job, ProviderChoice, ProviderSettings } from "../core/types";
import { formatHint } from "../utils/prompt";
import * as providers from "../utils/providers";
import { extractCode, splitAnswer } from "../utils/text";
import { deliver, prepare } from "./editor";
import { showExplanation } from "./explanation";
import { validateAndRepairTest } from "./test-runner";

export function updateStatusBar(): void {
	const { statusItem } = getRuntime();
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
	const { secrets } = getRuntime();
	const items = await Promise.all(
		API_IDS.map(async (id) => ({
			label: PROVIDER_LABEL[id],
			description: (await secrets.get(secretKey(id))) ? "chave definida" : providers.PRESETS[id].needsKey ? "sem chave" : "",
			id,
		}))
	);
	return (await vscode.window.showQuickPick(items, { placeHolder }))?.id;
}

export async function setApiKey(id?: providers.ApiProviderId): Promise<string | undefined> {
	const target = id ?? (await pickApiProvider("Para qual provedor definir a chave de API?"));
	if (!target) return undefined;
	const key = await vscode.window.showInputBox({
		prompt: `Chave de API · ${PROVIDER_LABEL[target]}`,
		placeHolder: "Cole a chave (fica no cofre do VS Code, nunca no settings.json)",
		password: true,
		ignoreFocusOut: true,
	});
	if (!key?.trim()) return undefined;
	await getRuntime().secrets.store(secretKey(target), key.trim());
	vscode.window.setStatusBarMessage(`CodeLens AI: chave de ${PROVIDER_LABEL[target]} salva.`, 4000);
	return key.trim();
}

export async function clearApiKey(): Promise<void> {
	const target = await pickApiProvider("Remover a chave de qual provedor?");
	if (!target) return;
	await getRuntime().secrets.delete(secretKey(target));
	vscode.window.setStatusBarMessage(`CodeLens AI: chave de ${PROVIDER_LABEL[target]} removida.`, 4000);
}

export async function selectProvider(): Promise<boolean> {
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
export async function ensureProviderReady(id: ProviderChoice): Promise<boolean> {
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
	if (!t.model && !(await selectApiModel(id))) return false;
	if (t.needsKey && !(await getRuntime().secrets.get(secretKey(id))) && !(await setApiKey(id))) return false;
	return true;
}

/** Antes de começar: se o provedor não está utilizável, guia a configuração completa e só então segue. */
export async function readyOrChoose(choice: ProviderChoice): Promise<boolean> {
	if (choice === "copilot" && !lmAvailable()) {
		const c = await vscode.window.showWarningMessage(
			"CodeLens AI: este IDE não expõe a API de modelos do VS Code (usada pelo Copilot). Quer escolher um provedor por API agora?",
			"Escolher provedor de IA"
		);
		return c ? selectProvider() : false;
	}
	return ensureProviderReady(choice);
}

async function saveProviderModel(id: providers.ApiProviderId, model: string): Promise<void> {
	const all = { ...cfg().get<Record<string, ProviderSettings>>("providers", {}) };
	all[id] = { ...(all[id] ?? {}), model };
	await cfg().update("providers", all, vscode.ConfigurationTarget.Global);
	updateStatusBar();
}

/** Lista os modelos do próprio provedor (sem nomes fixos) e grava a escolha. */
export async function selectApiModel(id: providers.ApiProviderId): Promise<string | undefined> {
	const t = resolveTarget(id);
	let key = await getRuntime().secrets.get(secretKey(id));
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

/** Resolve modelo/chave e executa uma chamada HTTP a um provedor por API com suporte a cancelamento e timeout. */
export async function executeApiGeneration(
	id: providers.ApiProviderId,
	prompt: string,
	options: {
		modelOverride?: string;
		title: string;
		outerToken?: vscode.CancellationToken;
		logContext?: string;
	}
): Promise<{ text: string; label: string } | undefined> {
	const t = resolveTarget(id, options.modelOverride);
	let model = t.model;
	if (!model) {
		model = (await selectApiModel(id)) ?? "";
		if (!model) return undefined;
	}
	let key = await getRuntime().secrets.get(secretKey(id));
	if (t.needsKey && !key) {
		key = await setApiKey(id);
		if (!key) return undefined;
	}

	const label = `${t.label} · ${model}`;
	if (options.logContext) log(`${options.logContext} (${id}/${model})`);

	const call = (token: vscode.CancellationToken) => {
		const ctrl = new AbortController();
		if (token.isCancellationRequested) ctrl.abort();
		token.onCancellationRequested(() => ctrl.abort());
		return providers.generate({ protocol: t.protocol, baseUrl: t.baseUrl, apiKey: key, model, maxTokens: cfg().get<number>("maxTokens", 4096) }, prompt, {
			signal: ctrl.signal,
			timeoutMs: timeoutFor(id),
		});
	};

	const text = options.outerToken
		? await call(options.outerToken)
		: await vscode.window.withProgress({ location: vscode.ProgressLocation.Notification, title: `${options.title} (${label})`, cancellable: true }, (_p, token) => call(token));
	return { text, label };
}

async function reportApiError(job: Job, id: providers.ApiProviderId, err: unknown, onRetry: (j: Job) => Promise<void>): Promise<void> {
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
		if (await setApiKey(id)) await runApi(job, id, onRetry);
	} else if (choice === "Escolher modelo") {
		if (await selectApiModel(id)) await runApi({ ...job, action: { ...job.action, model: undefined } }, id, onRetry);
	} else if (choice === "Trocar provedor") {
		if (await selectProvider()) await onRetry(job);
	} else if (choice === "Ver log") {
		getRuntime().out.show();
	}
}

export async function runApi(job: Job, id: providers.ApiProviderId, onRetry: (j: Job) => Promise<void>): Promise<void> {
	const p = await prepare(job, { api: true });
	if (!p) return;

	const kind = p.type;
	const wantExplanation = kind === "replace" && cfg().get<string>("explanationTarget", "output") !== "off";
	const prompt = kind === "explain" ? p.basePrompt : `${p.basePrompt}\n\n${formatHint(kind, wantExplanation)}`;

	let result: { text: string; label: string } | undefined;
	try {
		result = await executeApiGeneration(id, prompt, {
			modelOverride: job.action.model,
			title: `CodeLens AI · ${job.action.title} · ${job.name}`,
			logContext: `API: ${job.action.id} em ${job.name}`,
		});
	} catch (err) {
		if (err instanceof providers.ProviderError && err.code === "cancelled") return;
		const fb = providers.isFallbackEligibleError(err) ? fallbackChoice() : undefined;
		if (fb && fb.provider !== "copilot" && (fb.provider !== id || (fb.model && fb.model !== job.action.model))) {
			log(`API ${id}: alternando para fallback ${PROVIDER_LABEL[fb.provider]}${fb.model ? ` (${fb.model})` : ""} após erro: ${describe(err)}`);
			try {
				result = await executeApiGeneration(fb.provider, prompt, {
					modelOverride: fb.model,
					title: `CodeLens AI · ${job.action.title} · ${job.name} (fallback)`,
					logContext: `API fallback: ${job.action.id} em ${job.name}`,
				});
			} catch (fbErr) {
				if (fbErr instanceof providers.ProviderError && fbErr.code === "cancelled") return;
				await reportApiError(job, fb.provider, fbErr, onRetry);
				return;
			}
		} else {
			await reportApiError(job, id, err, onRetry);
			return;
		}
	}
	if (!result) return;

	p.source = result.label;
	if (kind === "explain") {
		showExplanation(job, result.label, result.text, true);
		return;
	}

	const { code, explanation } = kind === "replace" ? splitAnswer(result.text) : { code: extractCode(result.text), explanation: "" };
	if (!code.trim()) {
		vscode.window.showWarningMessage("CodeLens AI: o modelo não devolveu código.");
		return;
	}
	const outcome = await deliver(p, code);
	if (outcome === "applied" && explanation) showExplanation(job, result.label, explanation);

	if (kind === "newFile" && (outcome === "opened" || outcome === "applied") && p.testFramework && p.targetTestRel && vscode.workspace.isTrusted) {
		const folder = vscode.workspace.getWorkspaceFolder?.(job.uri) ?? vscode.workspace.workspaceFolders?.[0];
		if (!folder) return;
		const usedProvider = result.label.includes(PROVIDER_LABEL[id]) ? id : (fallbackChoice()?.provider ?? id);
		if (usedProvider === "copilot") return;
		await validateAndRepairTest({
			folder,
			frameworkName: p.testFramework,
			relTestPath: p.targetTestRel,
			languageId: p.doc.languageId,
			initialCode: code,
			generateFix: async (fixPrompt, attempt) => {
				try {
					const fixRes = await executeApiGeneration(usedProvider, fixPrompt, {
						modelOverride: job.action.model,
						title: `CodeLens AI · Corrigindo testes (tentativa ${attempt})`,
						logContext: `API test-fix ${attempt}: ${p.targetTestRel}`,
					});
					return fixRes ? extractCode(fixRes.text) : undefined;
				} catch (err) {
					if (err instanceof providers.ProviderError && err.code === "cancelled") return undefined;
					log(`test-runner: falha ao gerar correção (${attempt}): ${describe(err)}`);
					return undefined;
				}
			},
			applyCode: async (fixedCode) => {
				const targetUri = vscode.Uri.joinPath(folder.uri, ...p.targetTestRel!.split("/"));
				await deliver({ ...p, existingTestUri: targetUri }, fixedCode);
			},
		});
	}
}
