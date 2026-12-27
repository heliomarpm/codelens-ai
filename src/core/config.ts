import * as vscode from "vscode";
import * as providers from "../utils/providers";
import type { ApiTarget, LensAction, ProviderChoice, ProviderSettings } from "./types";

export const SECTION = "codelensAi";
export const cfg = () => vscode.workspace.getConfiguration(SECTION);

export const PROVIDER_LABEL: Record<ProviderChoice, string> = {
	copilot: "GitHub Copilot",
	...(Object.fromEntries(Object.entries(providers.PRESETS).map(([k, v]) => [k, v.label])) as Record<providers.ApiProviderId, string>),
};

export const API_IDS = Object.keys(providers.PRESETS) as providers.ApiProviderId[];

export const secretKey = (id: providers.ApiProviderId) => `codelens-ai.apiKey.${id}`;

export function activeActions(): LensAction[] {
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

export function currentProvider(action?: LensAction): ProviderChoice {
	const id = (action?.provider || cfg().get<string>("provider", "copilot")) as ProviderChoice;
	return id === "copilot" || id in providers.PRESETS ? id : "copilot";
}

export function effectiveChoice(overrideProvider?: string): ProviderChoice {
	const w = overrideProvider || cfg().get<string>("provider", "copilot");
	return w === "copilot" || w in providers.PRESETS ? (w as ProviderChoice) : "copilot";
}

/** Provedor/modelo secundário configurado para fallback automático (undefined quando desativado ou inválido). */
export function fallbackChoice(): { provider: ProviderChoice; model?: string } | undefined {
	const raw = cfg().get<string>("fallbackProvider", "").trim();
	if (!raw || (raw !== "copilot" && !(raw in providers.PRESETS))) return undefined;
	const model = cfg().get<string>("fallbackModel", "").trim() || undefined;
	return { provider: raw as ProviderChoice, model };
}

export function providerSettings(id: providers.ApiProviderId): ProviderSettings {
	return cfg().get<Record<string, ProviderSettings>>("providers", {})[id] ?? {};
}

export function resolveTarget(id: providers.ApiProviderId, modelOverride?: string): ApiTarget {
	const preset = providers.PRESETS[id];
	const s = providerSettings(id);
	const protocol: providers.Protocol = id === "custom" ? (s.protocol === "anthropic" ? "anthropic" : "openai") : preset.protocol;
	return {
		protocol,
		baseUrl: s.baseUrl || preset.baseUrl,
		model: modelOverride || s.model || "",
		needsKey: preset.needsKey,
		label: preset.label,
	};
}

export function timeoutFor(id: providers.ApiProviderId): number {
	const s = cfg().get<number>("timeoutSeconds", 0);
	return (s > 0 ? s : id === "ollama" ? 300 : 120) * 1000;
}

/** Traz para codelens-ai.* as configurações personalizadas de versões antigas (cleanLens.*). */
export async function migrateOldSettings(context: vscode.ExtensionContext): Promise<void> {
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
