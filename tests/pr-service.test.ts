import { beforeEach, describe, expect, it, vi } from "vitest";

const configValues = new Map<string, unknown>();
const infoMessages: string[] = [];
const warningMessages: string[] = [];
const statusMessages: string[] = [];
let gitRepo: unknown;
let quickPickResult: string | undefined;
let inputBoxResult: string | undefined;
let openedMarkdown = "";
let lmModels: Array<{ id: string; name: string; vendor: string; family: string; sendRequest: () => Promise<{ text: AsyncIterable<string> }> }> | undefined;

const { execFileMock } = vi.hoisted(() => ({
	execFileMock: vi.fn((_cmd: string, args: string[], _opts: unknown, cb: (err: Error | null, stdout: string, stderr: string) => void) => {
		if (args[0] === "for-each-ref") {
			cb(null, "main\nfeat/x\n", "");
			return;
		}
		if (args[0] === "log") {
			cb(null, "feat: add pr description\ntest: add tests\n", "");
			return;
		}
		if (args[0] === "diff") {
			cb(null, " src/a.ts | 10 ++++\n", "");
			return;
		}
		cb(null, "", "");
	}),
}));

vi.mock("node:child_process", () => ({
	execFile: execFileMock,
}));

vi.mock("vscode", () => {
	class EventEmitter<T> {
		event = (_listener: (e: T) => void) => ({ dispose: () => {} });
		fire(_data?: T) {}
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
	class LanguageModelError extends Error {
		code = "err";
	}
	// biome-ignore lint/complexity/noStaticOnlyClass: usado com instanceof no mock de vscode.Uri
	class Uri {
		static from(parts: { scheme: string; path: string }) {
			return { ...parts, toString: () => `${parts.scheme}:${parts.path}` };
		}
	}
	return {
		EventEmitter,
		CancellationTokenSource,
		LanguageModelError,
		Uri,
		StatusBarAlignment: { Left: 1, Right: 2 },
		ProgressLocation: { Notification: 15 },
		LanguageModelChatMessage: { User: (text: string) => ({ role: "user", text }) },
		get lm() {
			return lmModels === undefined
				? undefined
				: {
						selectChatModels: async () => lmModels,
					};
		},
		extensions: {
			getExtension: () =>
				gitRepo ? { isActive: true, exports: { getAPI: () => ({ git: { path: "git" }, repositories: [gitRepo], getRepository: () => gitRepo }) } } : undefined,
		},
		workspace: {
			getConfiguration: () => ({
				get: <T>(key: string, defaultValue?: T): T => (configValues.has(key) ? (configValues.get(key) as T) : (defaultValue as T)),
				inspect: () => undefined,
			}),
			openTextDocument: async (arg: { content?: string }) => {
				openedMarkdown = arg.content ?? "";
				return { languageId: "markdown" };
			},
		},
		commands: {
			executeCommand: async () => {},
		},
		window: {
			createOutputChannel: () => ({ appendLine: () => {}, show: () => {} }),
			createStatusBarItem: () => ({ text: "", tooltip: "", command: "", show: () => {}, hide: () => {} }),
			showQuickPick: async () => quickPickResult,
			showInputBox: async () => inputBoxResult,
			showTextDocument: async () => {},
			showInformationMessage: async (msg: string) => {
				infoMessages.push(msg);
				return undefined;
			},
			showWarningMessage: async (msg: string) => {
				warningMessages.push(msg);
				return undefined;
			},
			showErrorMessage: async () => undefined,
			setStatusBarMessage: (msg: string) => {
				statusMessages.push(msg);
			},
			withProgress: async (
				_opts: unknown,
				task: (p: { report: () => void }, token: { isCancellationRequested: boolean; onCancellationRequested: () => { dispose: () => void } }) => Promise<unknown>
			) => task({ report: () => {} }, { isCancellationRequested: false, onCancellationRequested: () => ({ dispose: () => {} }) }),
		},
	};
});

import type * as vscode from "vscode";
import { initRuntime } from "../src/core/runtime";
import { generatePrDescription } from "../src/git/pr-service";

describe("git/pr-service", () => {
	beforeEach(() => {
		configValues.clear();
		infoMessages.length = 0;
		warningMessages.length = 0;
		statusMessages.length = 0;
		openedMarkdown = "";
		quickPickResult = "main";
		inputBoxResult = undefined;
		gitRepo = {
			rootUri: { fsPath: "/repo" },
			state: { indexChanges: [], workingTreeChanges: [], untrackedChanges: [], HEAD: { name: "feat/x" } },
		};
		lmModels = [
			{
				id: "m1",
				name: "Model m1",
				vendor: "copilot",
				family: "gpt",
				sendRequest: async () => ({
					text: (async function* () {
						yield "## Resumo\n- Nova feature de PR";
					})(),
				}),
			},
		];
		execFileMock.mockClear();
		initRuntime({
			globalState: { get: () => undefined, update: async () => {} },
			secrets: { get: async () => undefined, store: async () => {}, delete: async () => {} },
			subscriptions: [],
		} as unknown as vscode.ExtensionContext);
	});

	it("gera descrição de PR em novo documento Markdown", async () => {
		await generatePrDescription();
		expect(openedMarkdown).toContain("## Resumo");
		expect(openedMarkdown).toContain("Nova feature de PR");
		expect(statusMessages[0]).toContain("descrição de PR gerada");
	});

	it("permite digitar branch manualmente e avisa quando não há commits/diff", async () => {
		quickPickResult = "$(edit) Digitar outra branch ou tag…";
		inputBoxResult = "v1.0.0";
		execFileMock.mockImplementation((_c: string, args: string[], _o: unknown, cb: (e: Error | null, s: string, se: string) => void) => {
			if (args[0] === "for-each-ref") cb(null, "main\n", "");
			else cb(null, "", "");
		});
		await generatePrDescription();
		expect(infoMessages[0]).toContain("não há commits nem diferenças");
	});

	it("encerra silenciosamente se usuário cancelar seleção de base", async () => {
		quickPickResult = undefined;
		await generatePrDescription();
		expect(openedMarkdown).toBe("");
	});

	it("cobre erro em diff --stat, descrição vazia, cancelamento e erro do modelo", async () => {
		// diff --stat falha, mas log funciona
		execFileMock.mockImplementation((_c: string, args: string[], _o: unknown, cb: (e: Error | null, s: string, se: string) => void) => {
			if (args[0] === "for-each-ref") cb(null, "main\n", "");
			else if (args[0] === "log") cb(null, "feat: x\n", "");
			else cb(new Error("diff failed"), "", "diff failed");
		});
		// resposta vazia
		lmModels = [
			{
				id: "m1",
				name: "Model m1",
				vendor: "copilot",
				family: "gpt",
				sendRequest: async () => ({
					text: (async function* () {
						yield "   ";
					})(),
				}),
			},
		];
		await generatePrDescription();
		expect(warningMessages.some((m) => m.includes("descrição vazia"))).toBe(true);

		// erro no modelo (não cancelado)
		lmModels = [
			{
				id: "m1",
				name: "Model m1",
				vendor: "copilot",
				family: "gpt",
				sendRequest: async () => {
					throw new Error("falha no modelo");
				},
			},
		];
		await generatePrDescription();

		// cancelado (ProviderError cancelled)
		const { ProviderError } = await import("../src/utils/providers");
		lmModels = [
			{
				id: "m1",
				name: "Model m1",
				vendor: "copilot",
				family: "gpt",
				sendRequest: async () => {
					throw new ProviderError("cancel", "cancelled");
				},
			},
		];
		await generatePrDescription();
	});
});
