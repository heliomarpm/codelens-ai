import { beforeEach, describe, expect, it, vi } from "vitest";

const configValues = new Map<string, unknown>();
const secretsStore = new Map<string, string>();
const statusBarMessages: string[] = [];
const warningMessages: string[] = [];
let quickPickResult: unknown;
let inputBoxResult: string | undefined;

vi.mock("vscode", () => {
	class EventEmitter<T> {
		event = (_listener: (e: T) => void) => ({ dispose: () => {} });
		fire(_data?: T) {}
	}
	return {
		EventEmitter,
		lm: undefined,
		StatusBarAlignment: { Left: 1, Right: 2 },
		ConfigurationTarget: { Global: 1, Workspace: 2 },
		ProgressLocation: { Notification: 15 },
		Uri: {
			from: (parts: { scheme: string; path: string }) => ({ ...parts, toString: () => `${parts.scheme}:${parts.path}` }),
		},
		workspace: {
			workspaceFolders: [{ uri: { fsPath: "/ws" } }],
			getConfiguration: () => ({
				get: <T>(key: string, defaultValue?: T): T => (configValues.has(key) ? (configValues.get(key) as T) : (defaultValue as T)),
				update: async (key: string, value: unknown) => {
					configValues.set(key, value);
				},
			}),
		},
		window: {
			showQuickPick: async () => quickPickResult,
			showInputBox: async () => inputBoxResult,
			showWarningMessage: async (msg: string) => {
				warningMessages.push(msg);
				return undefined;
			},
			showInformationMessage: async () => undefined,
			showErrorMessage: async () => undefined,
			setStatusBarMessage: (msg: string) => {
				statusBarMessages.push(msg);
			},
			withProgress: async (
				_opts: unknown,
				task: (p: { report: () => void }, token: { isCancellationRequested: boolean; onCancellationRequested: () => { dispose: () => void } }) => Promise<unknown>
			) =>
				task(
					{ report: () => {} },
					{
						isCancellationRequested: false,
						onCancellationRequested: () => ({ dispose: () => {} }),
					}
				),
		},
	};
});

import * as vscode from "vscode";
import { initRuntime } from "../src/core/runtime";
import { clearApiKey, ensureProviderReady, setApiKey, updateStatusBar } from "../src/execution/providers-ui";

function setupRuntime() {
	const statusItem = {
		text: "",
		tooltip: "",
		command: "",
		visible: false,
		show() {
			this.visible = true;
		},
		hide() {
			this.visible = false;
		},
	};
	const ctx = {
		globalState: { get: () => undefined, update: async () => {} },
		secrets: {
			get: async (k: string) => secretsStore.get(k),
			store: async (k: string, v: string) => {
				secretsStore.set(k, v);
			},
			delete: async (k: string) => {
				secretsStore.delete(k);
			},
		},
		subscriptions: [] as unknown[],
	};
	const prevWindow = vscode.window as unknown as Record<string, unknown>;
	prevWindow.createOutputChannel = () => ({ appendLine: () => {}, show: () => {} });
	prevWindow.createStatusBarItem = () => statusItem;
	initRuntime(ctx as unknown as vscode.ExtensionContext);
	return statusItem;
}

describe("execution/providers-ui", () => {
	beforeEach(() => {
		configValues.clear();
		secretsStore.clear();
		statusBarMessages.length = 0;
		warningMessages.length = 0;
		quickPickResult = undefined;
		inputBoxResult = undefined;
	});

	it("updateStatusBar oculta para copilot e exibe provedor e modelo para API", () => {
		const statusItem = setupRuntime();

		configValues.set("provider", "copilot");
		updateStatusBar();
		expect(statusItem.visible).toBe(false);

		configValues.set("provider", "anthropic");
		configValues.set("providers", { anthropic: { model: "claude-sonnet" } });
		updateStatusBar();
		expect(statusItem.visible).toBe(true);
		expect(statusItem.text).toContain("Anthropic");
		expect(statusItem.tooltip).toContain("claude-sonnet");
	});

	it("setApiKey e clearApiKey gravam e removem chaves no SecretStorage", async () => {
		setupRuntime();
		inputBoxResult = "  sk-test-123  ";
		expect(await setApiKey("openai")).toBe("sk-test-123");
		expect(secretsStore.get("codelensAi.apiKey.openai")).toBe("sk-test-123");

		quickPickResult = { id: "openai" };
		await clearApiKey();
		expect(secretsStore.has("codelensAi.apiKey.openai")).toBe(false);
	});

	it("ensureProviderReady avisa quando copilot está indisponível e valida ollama pronto com modelo", async () => {
		setupRuntime();
		expect(await ensureProviderReady("copilot")).toBe(false);
		expect(warningMessages).toHaveLength(1);

		configValues.set("providers", { ollama: { model: "qwen2.5-coder" } });
		expect(await ensureProviderReady("ollama")).toBe(true);
	});
});
