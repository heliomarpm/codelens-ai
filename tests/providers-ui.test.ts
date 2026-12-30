import { beforeEach, describe, expect, it, vi } from "vitest";

const configValues = new Map<string, unknown>();
const secretsStore = new Map<string, string>();
const statusBarMessages: string[] = [];
const warningMessages: string[] = [];
const infoMessages: string[] = [];
const errorMessages: string[] = [];
let quickPickQueue: unknown[] = [];
let inputBoxQueue: Array<string | undefined> = [];
let warningChoice: string | undefined;
let errorChoice: string | undefined;
let lmAvailableMock = false;
let workspaceTrusted = true;
let validateAndRepairImpl: (opts: {
	generateFix: (prompt: string, attempt: number) => Promise<string | undefined>;
	applyCode: (code: string) => Promise<void>;
}) => Promise<{ passed: boolean; attempts: number }> = async () => ({ passed: true, attempts: 0 });
let fetchMock: (url: string) => Promise<{ ok: boolean; status: number; text: () => Promise<string> }> = async () => ({
	ok: true,
	status: 200,
	text: async () => JSON.stringify({ data: [{ id: "model-a" }] }),
});

vi.mock("../src/execution/test-runner", () => ({
	validateAndRepairTest: (opts: {
		generateFix: (prompt: string, attempt: number) => Promise<string | undefined>;
		applyCode: (code: string) => Promise<void>;
	}) => validateAndRepairImpl(opts),
}));

vi.stubGlobal("fetch", (url: string) => fetchMock(url));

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
	}
	class WorkspaceEdit {
		replace() {}
	}
	class LanguageModelError extends Error {
		code = "err";
	}
	return {
		EventEmitter,
		Position,
		Range,
		WorkspaceEdit,
		LanguageModelError,
		EndOfLine: { LF: 1, CRLF: 2 },
		ViewColumn: { Beside: 2 },
		StatusBarAlignment: { Left: 1, Right: 2 },
		ConfigurationTarget: { Global: 1, Workspace: 2 },
		ProgressLocation: { Notification: 15 },
		get lm() {
			return lmAvailableMock ? { selectChatModels: async () => [] } : undefined;
		},
		Uri: {
			from: (parts: { scheme: string; path: string }) => ({ ...parts, toString: () => `${parts.scheme}:${parts.path}` }),
			joinPath: (base: { fsPath: string }, ...parts: string[]) => ({
				path: `${base.fsPath}/${parts.join("/")}`,
				fsPath: `${base.fsPath}/${parts.join("/")}`,
				toString: () => `file://${base.fsPath}/${parts.join("/")}`,
			}),
		},
		workspace: {
			get isTrusted() {
				return workspaceTrusted;
			},
			workspaceFolders: [{ uri: { fsPath: "/ws" } }],
			getWorkspaceFolder: () => ({ uri: { fsPath: "/ws" } }),
			fs: {
				stat: async () => {
					throw new Error("ENOENT");
				},
				readFile: async (uri: { path?: string }) => {
					if (uri.path?.endsWith("/package.json")) {
						return new TextEncoder().encode(JSON.stringify({ devDependencies: { vitest: "^5.0.0" } }));
					}
					throw new Error("ENOENT");
				},
				createDirectory: async () => {},
				writeFile: async () => {},
			},
			getConfiguration: () => ({
				get: <T>(key: string, defaultValue?: T): T => (configValues.has(key) ? (configValues.get(key) as T) : (defaultValue as T)),
				update: async (key: string, value: unknown) => {
					configValues.set(key, value);
				},
			}),
			openTextDocument: async (arg: unknown) => {
				if (arg && typeof arg === "object" && "content" in arg) return arg;
				return {
					uri: { path: "/a.ts", toString: () => "file:///a.ts" },
					languageId: "typescript",
					eol: 1,
					version: 1,
					lineCount: 3,
					getText: () => "function fn() {\n  return 1;\n}",
					lineAt: () => ({ text: "}" }),
				};
			},
			asRelativePath: () => "src/a.ts",
			applyEdit: async () => true,
		},
		commands: {
			executeCommand: async () => {},
		},
		window: {
			createOutputChannel: () => ({ appendLine: () => {}, show: () => {} }),
			createStatusBarItem: () => ({ text: "", tooltip: "", command: "", show: () => {}, hide: () => {} }),
			showTextDocument: async () => {},
			showQuickPick: async () => quickPickQueue.shift(),
			showInputBox: async () => inputBoxQueue.shift(),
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
import type { Job } from "../src/core/types";
import {
	clearApiKey,
	ensureProviderReady,
	executeApiGeneration,
	readyOrChoose,
	runApi,
	selectApiModel,
	selectProvider,
	setApiKey,
	updateStatusBar,
} from "../src/execution/providers-ui";

function setupRuntime() {
	const state = new Map<string, unknown>();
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
		globalState: {
			get: (k: string) => state.get(k),
			update: async (k: string, v: unknown) => {
				state.set(k, v);
			},
		},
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
	const rt = initRuntime(ctx as unknown as vscode.ExtensionContext);
	(rt as { statusItem: unknown }).statusItem = statusItem;
	return statusItem;
}

function makeJob(over: Partial<Job["action"]> = {}): Job {
	return {
		uri: { path: "/a.ts", toString: () => "file:///a.ts" } as vscode.Uri,
		sigLine: 0,
		endLine: 2,
		name: "fn",
		action: { id: "refactor", title: "Refatorar", type: "replace", prompt: "Refatore {{name}}\n{{code}}", ...over },
		at: Date.now(),
	};
}

describe("execution/providers-ui", () => {
	beforeEach(() => {
		configValues.clear();
		secretsStore.clear();
		statusBarMessages.length = 0;
		warningMessages.length = 0;
		infoMessages.length = 0;
		errorMessages.length = 0;
		quickPickQueue = [];
		inputBoxQueue = [];
		warningChoice = undefined;
		errorChoice = undefined;
		lmAvailableMock = false;
		fetchMock = async () => ({
			ok: true,
			status: 200,
			text: async () => JSON.stringify({ data: [{ id: "model-a" }] }),
		});
		setupRuntime();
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
		inputBoxQueue = ["  sk-test-123  "];
		expect(await setApiKey("openai")).toBe("sk-test-123");
		expect(secretsStore.get("codelensAi.apiKey.openai")).toBe("sk-test-123");

		// setApiKey sem id abre pickApiProvider
		quickPickQueue = [{ id: "anthropic" }];
		inputBoxQueue = ["sk-anth"];
		expect(await setApiKey()).toBe("sk-anth");

		quickPickQueue = [{ id: "openai" }];
		await clearApiKey();
		expect(secretsStore.has("codelensAi.apiKey.openai")).toBe(false);
	});

	it("ensureProviderReady e readyOrChoose cobrem copilot, custom e ollama", async () => {
		expect(await ensureProviderReady("copilot")).toBe(false);
		lmAvailableMock = true;
		expect(await ensureProviderReady("copilot")).toBe(true);

		lmAvailableMock = false;
		warningChoice = undefined;
		expect(await readyOrChoose("copilot")).toBe(false);

		configValues.set("providers", { ollama: { model: "qwen2.5-coder" } });
		expect(await ensureProviderReady("ollama")).toBe(true);

		inputBoxQueue = ["https://router.example.com/v1", "my-model"];
		quickPickQueue = ["$(edit) Digitar o nome do modelo…"];
		expect(await ensureProviderReady("custom")).toBe(true);
	});

	it("ensureProviderReady valida URL http insegura em provedor custom", async () => {
		const prev = vscode.window.showInputBox;
		let validationResult: string | undefined;
		(vscode.window as unknown as { showInputBox: unknown }).showInputBox = async (opts: { validateInput?: (v: string) => string | undefined }) => {
			validationResult = opts.validateInput?.("http://evil.example.com");
			return undefined;
		};
		try {
			expect(await ensureProviderReady("custom")).toBe(false);
			expect(validationResult).toContain("https://");
		} finally {
			(vscode.window as unknown as { showInputBox: unknown }).showInputBox = prev;
		}
	});

	it("selectProvider aplica escolha no workspace e configura provedor", async () => {
		configValues.set("providers", { ollama: { model: "llama3" } });
		quickPickQueue = [{ id: "ollama" }, "Só neste workspace"];
		expect(await selectProvider()).toBe(true);
		expect(configValues.get("provider")).toBe("ollama");

		quickPickQueue = [undefined];
		expect(await selectProvider()).toBe(false);
	});

	it("selectApiModel lista modelos e lida com falha na listagem", async () => {
		secretsStore.set("codelensAi.apiKey.openai", "sk-ok");
		quickPickQueue = ["model-a"];
		expect(await selectApiModel("openai")).toBe("model-a");

		fetchMock = async () => ({ ok: false, status: 500, text: async () => "boom" });
		quickPickQueue = ["$(edit) Digitar o nome do modelo…"];
		inputBoxQueue = ["manual-model"];
		expect(await selectApiModel("openai")).toBe("manual-model");
		expect(warningMessages.some((m) => m.includes("não consegui listar"))).toBe(true);
	});

	it("executeApiGeneration e runApi cobrem replace, explain, newFile, vazio e erro", async () => {
		configValues.set("providers", { openai: { model: "gpt-4o" } });
		secretsStore.set("codelensAi.apiKey.openai", "sk-ok");
		fetchMock = async () => ({
			ok: true,
			status: 200,
			text: async () => JSON.stringify({ choices: [{ message: { content: "```ts\nfunction fn() { return 2; }\n```\n- ok" }, finish_reason: "stop" }] }),
		});

		const gen = await executeApiGeneration("openai", "hi", { title: "Teste", logContext: "ctx" });
		expect(gen?.label).toBe("OpenAI · gpt-4o");

		await runApi(makeJob(), "openai", async () => {});
		await runApi(makeJob({ id: "test", type: "chat", apiType: "newFile" }), "openai", async () => {});
		expect(infoMessages.some((m) => m.includes("sem enxergar o resto do projeto"))).toBe(false);

		fetchMock = async () => ({
			ok: true,
			status: 200,
			text: async () => JSON.stringify({ choices: [{ message: { content: "Explicação direta" }, finish_reason: "stop" }] }),
		});
		await runApi(makeJob({ type: "chat" }), "openai", async () => {});
		await runApi(makeJob({ type: "replace" }), "openai", async () => {});
		expect(warningMessages.some((m) => m.includes("não devolveu código"))).toBe(true);

		fetchMock = async () => ({ ok: false, status: 401, text: async () => '{"error":{"message":"bad key"}}' });
		errorChoice = "Ver log";
		await runApi(makeJob(), "openai", async () => {});
		expect(errorMessages[0]).toContain("Chave de API inválida");

		// reportApiError: botões Definir chave de API, Escolher modelo e Trocar provedor
		errorChoice = "Definir chave de API";
		inputBoxQueue = [undefined];
		await runApi(makeJob(), "openai", async () => {});

		fetchMock = async () => ({ ok: false, status: 404, text: async () => '{"error":{"message":"model missing"}}' });
		errorChoice = "Escolher modelo";
		quickPickQueue = [undefined];
		await runApi(makeJob(), "openai", async () => {});

		fetchMock = async () => ({ ok: false, status: 429, text: async () => '{"error":{"message":"rate limit"}}' });
		errorChoice = "Trocar provedor";
		quickPickQueue = [undefined];
		await runApi(makeJob(), "openai", async () => {});
	});

	it("executeApiGeneration e selectApiModel retornam undefined se usuário cancelar modelo ou chave", async () => {
		quickPickQueue = [undefined];
		inputBoxQueue = [undefined];
		expect(await selectApiModel("openai")).toBeUndefined();

		secretsStore.set("codelensAi.apiKey.openai", "sk-ok");
		quickPickQueue = [undefined];
		expect(await executeApiGeneration("openai", "hi", { title: "T" })).toBeUndefined();

		configValues.set("providers", { openai: { model: "gpt-4o" } });
		secretsStore.delete("codelensAi.apiKey.openai");
		inputBoxQueue = [undefined];
		expect(await executeApiGeneration("openai", "hi", { title: "T" })).toBeUndefined();
	});

	it("runApi alterna automaticamente para fallbackProvider em erro de cota (429)", async () => {
		configValues.set("providers", { openai: { model: "gpt-4o" }, ollama: { model: "qwen2.5-coder" } });
		configValues.set("fallbackProvider", "ollama");
		configValues.set("fallbackModel", "qwen2.5-coder");
		secretsStore.set("codelensAi.apiKey.openai", "sk-ok");

		let callCount = 0;
		fetchMock = async (url: string) => {
			callCount++;
			if (url.includes("openai.com")) {
				return { ok: false, status: 429, text: async () => '{"error":{"message":"Quota exceeded"}}' };
			}
			return {
				ok: true,
				status: 200,
				text: async () => JSON.stringify({ choices: [{ message: { content: "```ts\nfunction fn() { return 42; }\n```" }, finish_reason: "stop" }] }),
			};
		};

		await runApi(makeJob(), "openai", async () => {});
		expect(callCount).toBe(2);
		expect(errorMessages).toHaveLength(0);

		// quando o fallback também falha, reporta o erro do provedor de fallback
		fetchMock = async (url: string) => ({
			ok: false,
			status: url.includes("openai.com") ? 429 : 500,
			text: async () => '{"error":{"message":"boom"}}',
		});
		errorChoice = undefined;
		await runApi(makeJob(), "openai", async () => {});
		expect(errorMessages.length).toBeGreaterThan(0);
	});

	it("runApi executa validateAndRepairTest para newFile e cobre generateFix e applyCode", async () => {
		workspaceTrusted = true;
		configValues.set("providers", { openai: { model: "gpt-4o" } });
		secretsStore.set("codelensAi.apiKey.openai", "sk-ok");
		fetchMock = async () => ({
			ok: true,
			status: 200,
			text: async () => JSON.stringify({ choices: [{ message: { content: "```ts\nit('ok', () => {});\n```" }, finish_reason: "stop" }] }),
		});

		const generated: Array<string | undefined> = [];
		const appliedCount = { value: 0 };
		validateAndRepairImpl = async (opts) => {
			const fixed = await opts.generateFix("fix prompt", 1);
			generated.push(fixed);
			if (fixed) {
				await opts.applyCode(fixed);
				appliedCount.value++;
			}
			// cobre erro não-cancelado no generateFix
			fetchMock = async () => ({ ok: false, status: 500, text: async () => '{"error":{"message":"boom"}}' });
			generated.push(await opts.generateFix("fix prompt 2", 2));
			return { passed: true, attempts: 1 };
		};

		await runApi(makeJob({ id: "test", type: "chat", apiType: "newFile" }), "openai", async () => {});
		expect(generated[0]).toContain("it('ok', () => {});");
		expect(generated[1]).toBeUndefined();
		expect(appliedCount.value).toBe(1);
	});
});
