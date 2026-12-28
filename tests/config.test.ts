import { beforeEach, describe, expect, it, vi } from "vitest";
import { activeActions, currentProvider, effectiveChoice, fallbackChoice, resolveTarget, secretKey, timeoutFor } from "../src/core/config";

const configStore = new Map<string, Record<string, unknown>>();
const inspectStore = new Map<string, { globalValue?: unknown }>();
const updatedCalls: Array<{ section: string; key: string; value: unknown; target: unknown }> = [];

vi.mock("vscode", () => ({
	ConfigurationTarget: { Global: 1, Workspace: 2 },
	workspace: {
		getConfiguration: (section: string) => ({
			get: <T>(key: string, defaultValue?: T): T => {
				const bag = configStore.get(section) ?? {};
				return (key in bag ? bag[key] : defaultValue) as T;
			},
			inspect: (key: string) => inspectStore.get(`${section}.${key}`),
			update: async (key: string, value: unknown, target: unknown) => {
				updatedCalls.push({ section, key, value, target });
				const bag = configStore.get(section) ?? {};
				bag[key] = value;
				configStore.set(section, bag);
			},
		}),
	},
}));


describe("core/config", () => {
	beforeEach(() => {
		configStore.clear();
		inspectStore.clear();
		updatedCalls.length = 0;
	});

	it("secretKey gera chave namespaced por provedor", () => {
		expect(secretKey("openai")).toBe("codelensAi.apiKey.openai");
		expect(secretKey("anthropic")).toBe("codelensAi.apiKey.anthropic");
	});

	it("activeActions filtra desabilitadas e aplica actionOverrides", () => {
		configStore.set("codelensAi", {
			actions: [
				{ id: "refactor", title: "Refatorar", prompt: "p1", provider: "copilot" },
				{ id: "disabled", title: "Desabilitada", prompt: "p2", enabled: false },
				{ id: "doc", title: "Documentar", prompt: "p3" },
			],
			actionOverrides: {
				refactor: { provider: "anthropic", model: "claude-x" },
			},
		});

		const actions = activeActions();
		expect(actions).toHaveLength(2);
		expect(actions[0].provider).toBe("anthropic");
		expect(actions[0].model).toBe("claude-x");
		expect(actions[1].id).toBe("doc");
	});

	it("currentProvider e effectiveChoice retornam copilot para valores inválidos", () => {
		configStore.set("codelensAi", { provider: "invalido" });
		expect(currentProvider()).toBe("copilot");
		expect(effectiveChoice("deepseek")).toBe("deepseek");
		expect(effectiveChoice("desconhecido")).toBe("copilot");
		expect(currentProvider({ id: "a", title: "A", prompt: "", provider: "ollama" })).toBe("ollama");
	});

	it("resolveTarget respeita protocolo customizado e defaults do preset", () => {
		configStore.set("codelensAi", {
			providers: {
				custom: { baseUrl: "https://router.example/v1", protocol: "anthropic", model: "m-custom" },
			},
		});
		const target = resolveTarget("custom");
		expect(target.protocol).toBe("anthropic");
		expect(target.baseUrl).toBe("https://router.example/v1");
		expect(target.model).toBe("m-custom");
		expect(resolveTarget("custom", "override-m").model).toBe("override-m");
		expect(resolveTarget("ollama").needsKey).toBe(false);
	});

	it("timeoutFor aplica default por provedor ou valor configurado", () => {
		expect(timeoutFor("ollama")).toBe(300_000);
		expect(timeoutFor("openai")).toBe(120_000);
		configStore.set("codelensAi", { timeoutSeconds: 45 });
		expect(timeoutFor("openai")).toBe(45_000);
	});

	// it("migrateOldSettings copia chaves de cleanLens sem sobrescrever existentes e ignora applyMode=chat", async () => {
	// 	inspectStore.set("cleanLens.minLines", { globalValue: 5 });
	// 	inspectStore.set("cleanLens.enabled", { globalValue: false });
	// 	inspectStore.set("codelensAi.enabled", { globalValue: true });
	// 	inspectStore.set("cleanLens.applyMode", { globalValue: "chat" });

	// 	const state = new Map<string, unknown>();
	// 	const context = {
	// 		globalState: {
	// 			get: (k: string) => state.get(k),
	// 			update: async (k: string, v: unknown) => {
	// 				state.set(k, v);
	// 			},
	// 		},
	// 	} as unknown as Parameters<typeof migrateOldSettings>[0];

	// 	await migrateOldSettings(context);
	// 	expect(updatedCalls).toHaveLength(1);
	// 	expect(updatedCalls[0].key).toBe("minLines");
	// 	expect(updatedCalls[0].value).toBe(5);
	// 	expect(state.get("migratedFromCleanLens")).toBe(true);
	// });

	it("fallbackChoice retorna undefined quando vazio/inválido e objeto quando configurado", () => {
		expect(fallbackChoice()).toBeUndefined();
		configStore.set("codelensAi", { fallbackProvider: "invalido" });
		expect(fallbackChoice()).toBeUndefined();
		configStore.set("codelensAi", { fallbackProvider: "deepseek", fallbackModel: "deepseek-chat" });
		expect(fallbackChoice()).toEqual({ provider: "deepseek", model: "deepseek-chat" });
		configStore.set("codelensAi", { fallbackProvider: "copilot", fallbackModel: "   " });
		expect(fallbackChoice()).toEqual({ provider: "copilot", model: undefined });
	});
});
