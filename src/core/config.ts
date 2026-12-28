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

export const secretKey = (id: providers.ApiProviderId) => `codelensAi.apiKey.${id}`;

/**
 * Recupera e processa a lista de ações ativas do sistema, aplicando eventuais
 * substituições (overrides) de provedor ou modelo configuradas pelo usuário.
 *
 * A função lê as configurações globais para obter a lista base de ações e um
 * dicionário de substituições (`actionOverrides`). Apenas as ações que não estão
 * explicitamente desativadas (`enabled !== false`) são retornadas.
 *
 * @returns Um array contendo as instâncias de {@link LensAction} ativas e com os overrides aplicados.
 *
 */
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

/**
 * Retorna o provedor atual com base na ação fornecida ou na configuração padrão.
 *
 * Esta função verifica se uma ação (`LensAction`) especifica um provedor. Caso contrário,
 * recupera o provedor configurado globalmente. Se o provedor resultante for inválido ou
 * desconhecido, o sistema retorna `"copilot"` como padrão de segurança.
 *
 * @param action - Ação opcional do Lens que pode conter a preferência de provedor.
 * @returns O identificador do provedor escolhido (`ProviderChoice`).
 *
 */
export function currentProvider(action?: LensAction): ProviderChoice {
	const id = (action?.provider || cfg().get<string>("provider", "copilot")) as ProviderChoice;
	return id === "copilot" || id in providers.PRESETS ? id : "copilot";
}

/**
 * Determina o provedor efetivo a ser utilizado, priorizando o valor fornecido
 * por parâmetro e recorrendo à configuração padrão ("copilot") caso ausente ou inválido.
 *
 * @param overrideProvider - Um provedor opcional para substituir a configuração atual.
 * @returns O provedor efetivo válido como um {@link ProviderChoice}.
 *
 */
export function effectiveChoice(overrideProvider?: string): ProviderChoice {
	const w = overrideProvider || cfg().get<string>("provider", "copilot");
	return w === "copilot" || w in providers.PRESETS ? (w as ProviderChoice) : "copilot";
}

/**
 * Recupera e valida a escolha de provedor de fallback e seu respectivo modelo a partir da configuração.
 *
 * @returns Um objeto contendo o `provider` e, opcionalmente, o `model` de fallback configurados,
 * ou `undefined` se nenhuma configuração válida for encontrada.
 *
 */
export function fallbackChoice(): { provider: ProviderChoice; model?: string } | undefined {
	const raw = cfg().get<string>("fallbackProvider", "").trim();
	if (!raw || (raw !== "copilot" && !(raw in providers.PRESETS))) return undefined;
	const model = cfg().get<string>("fallbackModel", "").trim() || undefined;
	return { provider: raw as ProviderChoice, model };
}

/**
 * Recupera as configurações específicas de um provedor de API com base no seu identificador.
 *
 * @param id - O identificador único do provedor de API cujas configurações serão buscadas.
 * @returns Um objeto contendo as configurações do provedor, ou um objeto vazio caso o provedor não esteja configurado.
 * @throws {Error} Pode lançar um erro se houver falha ao ler a configuração global.
 *
 */
export function providerSettings(id: providers.ApiProviderId): ProviderSettings {
	return cfg().get<Record<string, ProviderSettings>>("providers", {})[id] ?? {};
}

/**
 * Resolve e constrói o alvo de API (`ApiTarget`) com base no identificador do provedor
 * e em possíveis substituições de modelo.
 *
 * @param id - O identificador único do provedor de API.
 * @param modelOverride - Um nome de modelo opcional que substitui o padrão configurado ou do preset.
 * @returns O objeto `ApiTarget` configurado com protocolo, URL base, modelo e metadados.
 * @throws {Error} Lança um erro se o provedor não for encontrado ou se as configurações forem inválidas.
 *
 */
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

/**
 * Calcula o tempo limite (timeout) em milissegundos para um provedor de API específico.
 *
 * Utiliza a configuração global `timeoutSeconds` se definida. Caso contrário,
 * aplica um valor padrão baseado no identificador do provedor (300 segundos para "ollama",
 * 120 segundos para os demais).
 *
 * @param id - O identificador do provedor de API.
 * @returns O tempo limite em milissegundos.
 *
 */
export function timeoutFor(id: providers.ApiProviderId): number {
	const s = cfg().get<number>("timeoutSeconds", 0);
	return (s > 0 ? s : id === "ollama" ? 300 : 120) * 1000;
}

// /**
//  * Migra configurações legadas do plugin "CleanLens" para o contexto atual da extensão.
//  *
//  * Esta função verifica se a já foi executada anteriormente via `globalState`. Caso contrário,
//  * percorre uma lista de chaves específicas, copando os valores globais da configuração antiga
//  * para a nova configuração, desde que o usuário não tenha definido explicitamente um valor
//  * para a chave correspondente na nova configuração.
//  *
//  * A migração é tratada como "best-effort": erros durante a leitura ou escrita das
//  * configurações são engolidos silenciosamente para não impedir o carregamento da extensão.
//  * Ao final do processo, independentemente do sucesso ou falha na cópia dos dados,
//  * um flag é marcado no estado global para evitar execuções futuras.
//  *
//  * @param context - O contexto da extensão do VS Code, utilizado para acessar o estado global persistido.
//  * @throws Não lança exceções diretamente, porém o método é assíncrono e necessita ser agendado corretamente.
//  *
//  */
// export async function migrateOldSettings(context: vscode.ExtensionContext): Promise<void> {
// 	if (context.globalState.get("migratedFromCleanLens")) return;
// 	try {
// 		const old = vscode.workspace.getConfiguration("cleanLens");
// 		for (const k of ["enabled", "chatCommand", "symbolKinds", "languages", "minLines", "actions", "modelId", "fallbackToChat", "applyMode"]) {
// 			const v = old.inspect(k)?.globalValue;
// 			if (v === undefined || cfg().inspect(k)?.globalValue !== undefined) continue;
// 			if (k === "applyMode" && v === "chat") continue;
// 			await cfg().update(k, v, vscode.ConfigurationTarget.Global);
// 		}
// 	} catch {
// 		/* migração é best-effort */
// 	}
// 	await context.globalState.update("migratedFromCleanLens", true);
// }
