import { beforeEach, describe, expect, it, vi } from "vitest";

const configValues = new Map<string, unknown>();
const warningMessages: string[] = [];
const clipboardWrites: string[] = [];
let executedCommands: Array<{ cmd: string; args: unknown[] }> = [];
let throwOnExecute = false;
let quickPickResult: unknown;

vi.mock("vscode", () => {
	class EventEmitter<T> {
		event = (_listener: (e: T) => void) => ({ dispose: () => {} });
		fire(_data?: T) {}
	}
	return {
		EventEmitter,
		lm: undefined,
		ConfigurationTarget: { Global: 1, Workspace: 2 },
		ProgressLocation: { Notification: 15 },
		Uri: {
			from: (parts: { scheme: string; path: string }) => ({ ...parts, toString: () => `${parts.scheme}:${parts.path}` }),
		},
		env: {
			clipboard: {
				writeText: async (text: string) => {
					clipboardWrites.push(text);
				},
			},
		},
		workspace: {
			getConfiguration: () => ({
				get: <T>(key: string, defaultValue?: T): T => (configValues.has(key) ? (configValues.get(key) as T) : (defaultValue as T)),
				update: async (key: string, value: unknown) => {
					configValues.set(key, value);
				},
			}),
		},
		commands: {
			executeCommand: async (cmd: string, ...args: unknown[]) => {
				if (throwOnExecute) throw new Error("chat command unavailable");
				executedCommands.push({ cmd, args });
			},
		},
		window: {
			showQuickPick: async () => quickPickResult,
			showWarningMessage: async (msg: string) => {
				warningMessages.push(msg);
				return undefined;
			},
			showInformationMessage: async () => undefined,
			showErrorMessage: async () => undefined,
		},
	};
});

import type * as vscode from "vscode";
import { chatHandler, selectCopilotModel, sendPlainChat } from "../src/execution/copilot";

describe("execution/copilot", () => {
	beforeEach(() => {
		configValues.clear();
		warningMessages.length = 0;
		clipboardWrites.length = 0;
		executedCommands = [];
		throwOnExecute = false;
		quickPickResult = undefined;
	});

	it("sendPlainChat envia query ao chatCommand configurado", async () => {
		configValues.set("chatCommand", "workbench.action.chat.open");
		await sendPlainChat("Explique esta função");
		expect(executedCommands).toEqual([{ cmd: "workbench.action.chat.open", args: [{ query: "Explique esta função" }] }]);
	});

	it("sendPlainChat copia prompt para área de transferência se comando de chat falhar", async () => {
		throwOnExecute = true;
		await sendPlainChat("Prompt fallback");
		expect(clipboardWrites).toEqual(["Prompt fallback"]);
		expect(warningMessages).toHaveLength(1);
	});

	it("selectCopilotModel retorna false e avisa quando vscode.lm não está disponível", async () => {
		expect(await selectCopilotModel()).toBe(false);
		expect(warningMessages[0]).toContain("não expõe a API de modelos");
	});

	it("chatHandler orienta usuário quando não há job pendente", async () => {
		const markdown: string[] = [];
		const stream = {
			markdown: (text: string) => markdown.push(text),
			progress: () => {},
			anchor: () => {},
		};
		await chatHandler(
			{ model: { id: "m1" } } as unknown as vscode.ChatRequest,
			{} as vscode.ChatContext,
			stream as unknown as vscode.ChatResponseStream,
			{ isCancellationRequested: false } as vscode.CancellationToken
		);
		expect(markdown[0]).toContain("Clique em uma ação do CodeLens");
	});
});
