import * as assert from "node:assert/strict";
import { beforeEach, describe, it, vi } from "vitest";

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

import { activeActions, currentProvider, effectiveChoice, migrateOldSettings, resolveTarget, secretKey, timeoutFor } from "../src/core/config";

describe("core/config", () => {
	beforeEach(() => {
		configStore.clear();
		inspectStore.clear();
		updatedCalls.length = 0;
	});

	it("secretKey gera chave namespaced por provedor", () => {
		assert.equal(secretKey("openai"), "codelensAi.apiKey.openai");
		assert.equal(secretKey("anthropic"), "codelensAi.apiKey.anthropic");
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
		assert.equal(actions.length, 2);
		assert.equal(actions[0].provider, "anthropic");
		assert.equal(actions[0].model, "claude-x");
		assert.equal(actions[1].id, "doc");
	});

	it("currentProvider e effectiveChoice retornam copilot para valores inválidos", () => {
		configStore.set("codelensAi", { provider: "invalido" });
		assert.equal(currentProvider(), "copilot");
		assert.equal(effectiveChoice("deepseek"), "deepseek");
		assert.equal(effectiveChoice("desconhecido"), "copilot");
		assert.equal(currentProvider({ id: "a", title: "A", prompt: "", provider: "ollama" }), "ollama");
	});

	it("resolveTarget respeita protocolo customizado e defaults do preset", () => {
		configStore.set("codelensAi", {
			providers: {
				custom: { baseUrl: "https://router.example/v1", protocol: "anthropic", model: "m-custom" },
			},
		});
		const target = resolveTarget("custom");
		assert.equal(target.protocol, "anthropic");
		assert.equal(target.baseUrl, "https://router.example/v1");
		assert.equal(target.model, "m-custom");
		assert.equal(resolveTarget("custom", "override-m").model, "override-m");
		assert.equal(resolveTarget("ollama").needsKey, false);
	});

	it("timeoutFor aplica default por provedor ou valor configurado", () => {
		assert.equal(timeoutFor("ollama"), 300_000);
		assert.equal(timeoutFor("openai"), 120_000);
		configStore.set("codelensAi", { timeoutSeconds: 45 });
		assert.equal(timeoutFor("openai"), 45_000);
	});

	it("migrateOldSettings copia chaves de cleanLens sem sobrescrever existentes e ignora applyMode=chat", async () => {
		inspectStore.set("cleanLens.minLines", { globalValue: 5 });
		inspectStore.set("cleanLens.enabled", { globalValue: false });
		inspectStore.set("codelensAi.enabled", { globalValue: true });
		inspectStore.set("cleanLens.applyMode", { globalValue: "chat" });

		const state = new Map<string, unknown>();
		const context = {
			globalState: {
				get: (k: string) => state.get(k),
				update: async (k: string, v: unknown) => {
					state.set(k, v);
				},
			},
		} as unknown as Parameters<typeof migrateOldSettings>[0];

		await migrateOldSettings(context);
		assert.equal(updatedCalls.length, 1);
		assert.equal(updatedCalls[0].key, "minLines");
		assert.equal(updatedCalls[0].value, 5);
		assert.equal(state.get("migratedFromCleanLens"), true);
	});
});
