import { beforeEach, describe, expect, it, vi } from "vitest";

const configValues = new Map<string, unknown>();
const stateValues = new Map<string, unknown>();
const warningMessages: string[] = [];
const infoMessages: string[] = [];
const errorMessages: string[] = [];
const clipboardWrites: string[] = [];
let executedCommands: Array<{ cmd: string; args: unknown[] }> = [];
let throwOnExecute = false;
let quickPickResult: unknown;
let errorChoice: string | undefined;
let warningChoice: string | undefined;
let lmModels: Array<{ id: string; name: string; vendor: string; family: string; sendRequest: () => Promise<{ text: AsyncIterable<string> }> }> | undefined;
let fakeDocText = "function fn() {\n  return 1;\n}";

vi.mock("vscode", () => {
	class EventEmitter<T> {
		event = (_listener: (e: T) => void) => ({ dispose: () => {} });
		fire(_data?: T) {}
	}
	class Position {
		constructor(
			public readonly line: number,
			public readonly character: number
		) {}
	}
	class Location {
		constructor(
			public readonly uri: unknown,
			public readonly position: Position
		) {}
	}
	class Range {
		public readonly start: Position;
		public readonly end: Position;
		constructor(sL: number, sC: number, eL: number, eC: number) {
			this.start = new Position(sL, sC);
			this.end = new Position(eL, eC);
		}
	}
	class WorkspaceEdit {
		replace() {}
	}
	class LanguageModelError extends Error {
		code = "err";
	}
	class CancellationTokenSource {
		public readonly token = {
			isCancellationRequested: false,
			onCancellationRequested: () => ({ dispose: () => {} }),
		};
		cancel() {
			this.token.isCancellationRequested = true;
		}
		dispose() {}
	}
	return {
		EventEmitter,
		CancellationTokenSource,
		Position,
		Location,
		Range,
		WorkspaceEdit,
		LanguageModelError,
		EndOfLine: { LF: 1, CRLF: 2 },
		ViewColumn: { Beside: 2 },
		StatusBarAlignment: { Left: 1, Right: 2 },
		ConfigurationTarget: { Global: 1, Workspace: 2 },
		ProgressLocation: { Notification: 15 },
		LanguageModelChatMessage: { User: (text: string) => ({ role: "user", text }) },
		get lm() {
			return lmModels === undefined
				? undefined
				: {
						selectChatModels: async (selector?: { id?: string }) => (selector?.id ? lmModels?.filter((m) => m.id === selector.id) : lmModels!),
					};
		},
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
			openTextDocument: async () => ({
				uri: { path: "/a.ts", toString: () => "file:///a.ts" },
				languageId: "typescript",
				eol: 1,
				version: 1,
				lineCount: fakeDocText.split("\n").length,
				getText: () => fakeDocText,
				lineAt: (n: number) => ({ text: fakeDocText.split("\n")[n] ?? "" }),
			}),
			asRelativePath: () => "src/a.ts",
			applyEdit: async () => true,
		},
		commands: {
			executeCommand: async (cmd: string, ...args: unknown[]) => {
				if (throwOnExecute) throw new Error("chat command unavailable");
				executedCommands.push({ cmd, args });
			},
		},
		window: {
			createOutputChannel: () => ({ appendLine: () => {}, show: () => {} }),
			createStatusBarItem: () => ({ text: "", tooltip: "", command: "", show: () => {}, hide: () => {} }),
			showTextDocument: async () => {},
			showQuickPick: async () => quickPickResult,
			showWarningMessage: async (msg: string) => {
				warningMessages.push(msg);
				return warningChoice;
			},
			showInformationMessage: async (msg: string) => {
				infoMessages.push(msg);
				return undefined;
			},
			showErrorMessage: async (msg: string) => {
				errorMessages.push(msg);
				return errorChoice;
			},
			setStatusBarMessage: () => {},
			withProgress: async (
				_opts: unknown,
				task: (p: { report: () => void }, token: { isCancellationRequested: boolean; onCancellationRequested: () => { dispose: () => void } }) => Promise<unknown>
			) => task({ report: () => {} }, { isCancellationRequested: false, onCancellationRequested: () => ({ dispose: () => {} }) }),
		},
	};
});

import type * as vscode from "vscode";
import { initRuntime } from "../src/core/runtime";
import type { Job } from "../src/core/types";
import { askModel, chatHandler, runDirect, runViaChat, selectCopilotModel, sendPlainChat } from "../src/execution/copilot";

function makeModel(id: string, responseText: string, shouldThrow?: Error) {
	return {
		id,
		name: `Model ${id}`,
		vendor: "copilot",
		family: "gpt",
		sendRequest: async () => {
			if (shouldThrow) throw shouldThrow;
			return {
				text: (async function* () {
					yield responseText;
				})(),
			};
		},
	};
}

function makeJob(over: Partial<Job> = {}): Job {
	return {
		uri: { path: "/a.ts", toString: () => "file:///a.ts" } as vscode.Uri,
		sigLine: 0,
		endLine: 2,
		name: "fn",
		action: { id: "refactor", title: "Refatorar", type: "replace", prompt: "Refatore {{name}}\n{{code}}" },
		at: Date.now(),
		...over,
	};
}

describe("execution/copilot", () => {
	beforeEach(() => {
		configValues.clear();
		stateValues.clear();
		warningMessages.length = 0;
		infoMessages.length = 0;
		errorMessages.length = 0;
		clipboardWrites.length = 0;
		executedCommands = [];
		throwOnExecute = false;
		quickPickResult = undefined;
		errorChoice = undefined;
		warningChoice = undefined;
		lmModels = undefined;
		fakeDocText = "function fn() {\n  return 1;\n}";
		initRuntime({
			globalState: {
				get: (k: string) => stateValues.get(k),
				update: async (k: string, v: unknown) => {
					stateValues.set(k, v);
				},
			},
			secrets: { get: async () => undefined, store: async () => {}, delete: async () => {} },
			subscriptions: [],
		} as unknown as vscode.ExtensionContext);
	});

	it("sendPlainChat envia query ao chatCommand e faz fallback para clipboard", async () => {
		configValues.set("chatCommand", "workbench.action.chat.open");
		await sendPlainChat("Explique esta função");
		expect(executedCommands).toEqual([{ cmd: "workbench.action.chat.open", args: [{ query: "Explique esta função" }] }]);

		throwOnExecute = true;
		await sendPlainChat("Prompt fallback");
		expect(clipboardWrites).toEqual(["Prompt fallback"]);
		expect(warningMessages).toHaveLength(1);
	});

	it("selectCopilotModel cobre lm indisponível, sem modelos, cancelado e seleção", async () => {
		expect(await selectCopilotModel()).toBe(false);
		expect(warningMessages[0]).toContain("não expõe a API de modelos");

		lmModels = [];
		expect(await selectCopilotModel()).toBe(false);

		lmModels = [makeModel("m1", "ok")];
		quickPickResult = undefined;
		expect(await selectCopilotModel()).toBe(false);

		quickPickResult = { id: "m1" };
		expect(await selectCopilotModel()).toBe(true);
		expect(configValues.get("modelId")).toBe("m1");
	});

	it("askModel seleciona modelo salvo, único ou via quick pick e lida com cancelamento/erro", async () => {
		await expect(askModel("hi", "t")).rejects.toThrow("não expõe");

		lmModels = [];
		await expect(askModel("hi", "t")).rejects.toThrow("Nenhum modelo");

		lmModels = [makeModel("m1", "resposta")];
		expect(
			await askModel("hi", "t", undefined, { isCancellationRequested: false, onCancellationRequested: () => ({ dispose: () => {} }) } as unknown as vscode.CancellationToken)
		).toBe("resposta");

		configValues.set("modelId", "inexistente");
		lmModels = [makeModel("m1", "r1"), makeModel("m2", "r2")];
		quickPickResult = undefined;
		expect(await askModel("hi", "t")).toBeUndefined();

		quickPickResult = { model: lmModels[1] };
		expect(await askModel("hi", "t")).toBe("r2");
		expect(configValues.get("modelId")).toBe("m2");
	});

	it("askModel lança ProviderError timeout quando excede timeoutSeconds", async () => {
		vi.useFakeTimers();
		try {
			configValues.set("timeoutSeconds", 1);
			lmModels = [
				{
					id: "slow",
					name: "Slow",
					vendor: "copilot",
					family: "gpt",
					sendRequest: async () => ({
						text: (async function* () {
							await new Promise((resolve) => setTimeout(resolve, 5000));
							yield "tarde demais";
						})(),
					}),
				},
			];
			const p = askModel("hi", "t");
			const assertion = expect(p).rejects.toMatchObject({ name: "ProviderError", code: "timeout" });
			await vi.advanceTimersByTimeAsync(5100);
			await assertion;
		} finally {
			vi.useRealTimers();
		}
	});

	it("runDirect aplica código, avisa vazio, trata erro de quota e fallbackToChat", async () => {
		lmModels = [makeModel("m1", "```ts\nfunction fn() { return 2; }\n```")];
		await runDirect(makeJob(), async () => {});

		lmModels = [makeModel("m1", "```ts\n   \n```")];
		await runDirect(makeJob(), async () => {});
		expect(warningMessages.some((m) => m.includes("não devolveu código"))).toBe(true);

		lmModels = [makeModel("m1", "", new Error("quota exceeded"))];
		errorChoice = "Abrir no chat";
		await runDirect(makeJob(), async () => {});
		expect(errorMessages[0]).toContain("limite de créditos");

		configValues.set("fallbackToChat", true);
		await runDirect(makeJob(), async () => {});
		expect(infoMessages[0]).toContain("Abri o chat");

		// erro com escolha de modelo e Ver log
		configValues.set("fallbackToChat", false);
		errorChoice = "Ver log";
		await runDirect(makeJob(), async () => {});
		errorChoice = "Escolher outro modelo";
		quickPickResult = { id: "m1" };
		await runDirect(makeJob(), async () => {}, true);

		lmModels = undefined;
		warningChoice = undefined;
		await runDirect(makeJob(), async () => {});
		expect(warningMessages.some((m) => m.includes("não expõe"))).toBe(true);
	});

	it("runViaChat limpa pending se participante não responder no timeout", async () => {
		vi.useFakeTimers();
		try {
			await runViaChat(makeJob(), async () => {});
			await vi.advanceTimersByTimeAsync(20_000);
			expect(warningMessages.some((m) => m.includes("não acionou o participante"))).toBe(true);
		} finally {
			vi.useRealTimers();
		}
	});

	it("runViaChat + chatHandler executam fluxo completo, resposta sem código e erro", async () => {
		const markdown: string[] = [];
		const stream = {
			markdown: (text: string) => markdown.push(text),
			progress: () => {},
			anchor: () => {},
		};
		const req = { model: makeModel("m1", "```ts\nfunction fn() { return 9; }\n```\n- trocou 1 por 9") } as unknown as vscode.ChatRequest;
		const token = { isCancellationRequested: false } as vscode.CancellationToken;

		await chatHandler(req, {} as vscode.ChatContext, stream as unknown as vscode.ChatResponseStream, token);
		expect(markdown[0]).toContain("Clique em uma ação do CodeLens");

		markdown.length = 0;
		await runViaChat(makeJob(), async () => {});
		await chatHandler(req, {} as vscode.ChatContext, stream as unknown as vscode.ChatResponseStream, token);
		expect(markdown.join("")).toContain("aplicado em");
		expect(markdown.join("")).toContain("trocou 1 por 9");

		// sem bloco de código
		markdown.length = 0;
		await runViaChat(makeJob(), async () => {});
		await chatHandler({ model: makeModel("m1", "só texto") } as unknown as vscode.ChatRequest, {} as vscode.ChatContext, stream as unknown as vscode.ChatResponseStream, token);
		expect(markdown.join("")).toContain("Não encontrei bloco de código");

		// erro no envio
		markdown.length = 0;
		await runViaChat(makeJob(), async () => {});
		await chatHandler(
			{ model: makeModel("m1", "", new Error("falha simulada")) } as unknown as vscode.ChatRequest,
			{} as vscode.ChatContext,
			stream as unknown as vscode.ChatResponseStream,
			token
		);
		expect(markdown.join("")).toContain("falha simulada");

		// fallback para runDirect se comando de chat falhar
		throwOnExecute = true;
		lmModels = [makeModel("m1", "```ts\nconst a = 1;\n```")];
		await runViaChat(makeJob(), async () => {});
	});
});
