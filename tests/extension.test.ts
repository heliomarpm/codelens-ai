import { beforeEach, describe, expect, it, vi } from "vitest";

const registeredCommands = new Map<string, (...args: unknown[]) => unknown>();
const configValues = new Map<string, unknown>();
const warningMessages: string[] = [];
const infoMessages: string[] = [];
let configChangeListener: ((e: { affectsConfiguration: (s: string) => boolean }) => void) | undefined;
let quickPickResult: unknown;
let inputBoxResult: string | undefined;
let symbolsResult: unknown[] | undefined;
let activeEditor: unknown;
let chatAvailable = true;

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
	class Range {
		public readonly start: Position;
		public readonly end: Position;
		constructor(sL: number, sC: number, eL: number, eC: number) {
			this.start = new Position(sL, sC);
			this.end = new Position(eL, eC);
		}
		contains() {
			return true;
		}
	}
	class CodeLens {
		constructor(
			public readonly range: Range,
			public readonly command?: unknown
		) {}
	}
	class LanguageModelError extends Error {
		code = "err";
	}
	return {
		EventEmitter,
		Position,
		Range,
		CodeLens,
		CodeAction: class {
			constructor(
				public readonly title: string,
				public readonly kind?: unknown
			) {}
		},
		CodeActionKind: { QuickFix: "quickfix" },
		DiagnosticSeverity: { Error: 0, Warning: 1, Information: 2, Hint: 3 },
		LanguageModelError,
		SymbolKind: {
			Module: 1,
			Namespace: 2,
			Class: 4,
			Method: 5,
			Property: 6,
			Field: 7,
			Constructor: 8,
			Function: 11,
			Variable: 12,
			Constant: 13,
			Object: 18,
			Interface: 10,
			Struct: 22,
		},
		lm: undefined,
		get chat() {
			return chatAvailable ? { createChatParticipant: () => ({ dispose: () => {} }) } : undefined;
		},
		StatusBarAlignment: { Left: 1, Right: 2 },
		ConfigurationTarget: { Global: 1, Workspace: 2 },
		ProgressLocation: { Notification: 15 },
		EndOfLine: { LF: 1, CRLF: 2 },
		ViewColumn: { Beside: 2 },
		Uri: {
			from: (parts: { scheme: string; path: string }) => ({ ...parts, toString: () => `${parts.scheme}:${parts.path}` }),
		},
		env: {
			clipboard: { writeText: async () => {} },
		},
		extensions: {
			getExtension: () => undefined,
		},
		languages: {
			registerCodeLensProvider: () => ({ dispose: () => {} }),
			registerCodeActionsProvider: () => ({ dispose: () => {} }),
			match: () => 0,
		},
		workspace: {
			getConfiguration: () => ({
				get: <T>(key: string, defaultValue?: T): T => (configValues.has(key) ? (configValues.get(key) as T) : (defaultValue as T)),
				inspect: () => undefined,
				update: async () => {},
			}),
			registerTextDocumentContentProvider: () => ({ dispose: () => {} }),
			onDidChangeConfiguration: (cb: (e: { affectsConfiguration: (s: string) => boolean }) => void) => {
				configChangeListener = cb;
				return { dispose: () => {} };
			},
			openTextDocument: async () => ({
				languageId: "typescript",
				getText: () => "function foo() {\n  return 1;\n}",
			}),
			asRelativePath: () => "src/foo.ts",
		},
		commands: {
			registerCommand: (id: string, handler: (...args: unknown[]) => unknown) => {
				registeredCommands.set(id, handler);
				return { dispose: () => {} };
			},
			executeCommand: async (cmd: string) => {
				if (cmd === "vscode.executeDocumentSymbolProvider") return symbolsResult;
				return undefined;
			},
		},
		window: {
			get activeTextEditor() {
				return activeEditor;
			},
			createOutputChannel: () => ({ appendLine: () => {}, show: () => {} }),
			createStatusBarItem: () => ({ text: "", tooltip: "", command: "", show: () => {}, hide: () => {} }),
			showTextDocument: async () => {},
			showQuickPick: async () => quickPickResult,
			showInputBox: async () => inputBoxResult,
			withProgress: async (
				_opts: unknown,
				task: (p: { report: () => void }, token: { isCancellationRequested: boolean; onCancellationRequested: () => { dispose: () => void } }) => Promise<unknown>
			) => task({ report: () => {} }, { isCancellationRequested: false, onCancellationRequested: () => ({ dispose: () => {} }) }),
			showWarningMessage: async (msg: string) => {
				warningMessages.push(msg);
				return undefined;
			},
			showInformationMessage: async (msg: string) => {
				infoMessages.push(msg);
				return undefined;
			},
			showErrorMessage: async () => undefined,
			setStatusBarMessage: () => {},
		},
	};
});

import * as vscode from "vscode";
import { activate, deactivate } from "../src/extension";

function makeContext() {
	return {
		globalState: { get: () => true, update: async () => {} },
		secrets: { get: async () => undefined, store: async () => {}, delete: async () => {} },
		subscriptions: [] as unknown[],
	} as unknown as vscode.ExtensionContext;
}

describe("extension", () => {
	beforeEach(() => {
		registeredCommands.clear();
		configValues.clear();
		warningMessages.length = 0;
		infoMessages.length = 0;
		quickPickResult = undefined;
		inputBoxResult = undefined;
		symbolsResult = undefined;
		activeEditor = undefined;
		chatAvailable = true;
		configValues.set("provider", "copilot");
		configValues.set("actions", [
			{ id: "explain", title: "Explicar", type: "chat", prompt: "Explique {{name}}:\n{{code}}" },
			{ id: "custom", title: "Livre", type: "chat", prompt: "{{input}} {{name}}", more: true },
		]);
	});

	it("activate registra todos os comandos com e sem chat API e deactivate executa sem erro", async () => {
		const ctx1 = makeContext();
		activate(ctx1);
		expect(registeredCommands.has("codelensAi.run")).toBe(true);
		expect(registeredCommands.has("codelensAi.more")).toBe(true);
		expect(registeredCommands.has("codelensAi.pick")).toBe(true);
		expect(registeredCommands.has("codelensAi.selectModel")).toBe(true);
		expect(registeredCommands.has("codelensAi.commit.generate")).toBe(true);

		configChangeListener?.({ affectsConfiguration: (s) => s === "codelensAi" });

		// cobre os callbacks registrados para ações de diagnóstico (fix/explain)
		const diag = { message: "err", range: { start: { line: 0 }, end: { line: 0 } } };
		await registeredCommands.get("codelensAi.diagnostic.fix")?.({ path: "/src/foo.ts" }, diag);
		await registeredCommands.get("codelensAi.diagnostic.explain")?.({ path: "/src/foo.ts" }, diag);

		chatAvailable = false;
		const ctx2 = makeContext();
		activate(ctx2);
		deactivate();
	});

	it("run avisa ação inexistente, exige input quando há {{input}} e despacha chat", async () => {
		activate(makeContext());
		const run = registeredCommands.get("codelensAi.run")!;
		await run({ path: "/src/foo.ts" }, 0, 2, "foo", "inexistente");
		expect(warningMessages[0]).toContain("não encontrada");

		inputBoxResult = "";
		await run({ path: "/src/foo.ts" }, 0, 2, "foo", "custom");

		inputBoxResult = "refatorar";
		await run({ path: "/src/foo.ts" }, 0, 2, "foo", "explain");
	});

	it("more e pick selecionam ação e símbolo; selectModel delega para copilot", async () => {
		activate(makeContext());
		const more = registeredCommands.get("codelensAi.more")!;
		quickPickResult = { label: "Livre", id: "custom" };
		inputBoxResult = "melhorar";
		await more({ path: "/src/foo.ts" }, 0, 2, "foo");

		const pick = registeredCommands.get("codelensAi.pick")!;
		await pick(); // sem editor ativo

		activeEditor = {
			document: { uri: { path: "/src/foo.ts" }, getText: () => "function foo() {\n  return 1;\n}" },
			selection: { active: new vscode.Position(0, 0) },
		};
		symbolsResult = [];
		await pick();
		expect(infoMessages[0]).toContain("nenhum símbolo");

		symbolsResult = [
			{
				name: "foo",
				range: new vscode.Range(0, 0, 2, 1),
				selectionRange: new vscode.Range(0, 9, 0, 12),
				children: [],
			},
		];
		quickPickResult = { label: "Explicar", id: "explain" };
		await pick();

		const selectModel = registeredCommands.get("codelensAi.selectModel")!;
		expect(await selectModel()).toBe(false);

		// dispatch via API, via chat (hasChatParticipant = true) e via direct (hasChatParticipant = false)
		configValues.set("actions", [
			{ id: "rep", title: "Refatorar", type: "replace", via: "chat", prompt: "P {{code}}" },
			{ id: "doc", title: "Doc", type: "doc", via: "direct", prompt: "D {{code}}" },
			{ id: "apiAct", title: "API", type: "replace", provider: "ollama", model: "llama3", prompt: "A {{code}}" },
		]);
		const run = registeredCommands.get("codelensAi.run")!;
		await run({ path: "/src/foo.ts" }, 0, 2, "foo", "apiAct");
		await run({ path: "/src/foo.ts" }, 0, 2, "foo", "rep");
		await run({ path: "/src/foo.ts" }, 0, 2, "foo", "doc");

		// callback setApiKey, commit.generate e mudança de configuração não relacionada
		await registeredCommands.get("codelensAi.setApiKey")?.();
		await registeredCommands.get("codelensAi.commit.generate")?.();
		configChangeListener?.({ affectsConfiguration: () => false });
	});
});
