import { beforeEach, describe, expect, it, vi } from "vitest";

const configValues = new Map<string, unknown>();
const inspectValues = new Map<string, { globalValue?: unknown; workspaceValue?: unknown; workspaceFolderValue?: unknown }>();
const commandsExecuted: Array<{ cmd: string; args: unknown[] }> = [];
const infoMessages: string[] = [];
const warningMessages: string[] = [];
const errorMessages: string[] = [];
const writtenFiles: string[] = [];
let workspaceTrusted = true;
let fileContent: string | undefined;
let gitRepo: unknown;
let infoChoice: string | undefined;
let errorChoice: string | undefined;
let lmModels: Array<{ id: string; name: string; vendor: string; family: string; sendRequest: () => Promise<{ text: AsyncIterable<string> }> }> | undefined;

vi.mock("vscode", () => {
	class EventEmitter<T> {
		event = (_listener: (e: T) => void) => ({ dispose: () => {} });
		fire(_data?: T) {}
	}
	class CancellationTokenSource {
		private listeners: Array<() => void> = [];
		public readonly token = {
			isCancellationRequested: false,
			onCancellationRequested: (cb: () => void) => {
				this.listeners.push(cb);
				return { dispose: () => {} };
			},
		};
		cancel() {
			this.token.isCancellationRequested = true;
			for (const cb of this.listeners) cb();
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
		static joinPath(base: { fsPath: string }, ...parts: string[]) {
			return { fsPath: [base.fsPath, ...parts].join("/") };
		}
	}
	return {
		EventEmitter,
		CancellationTokenSource,
		LanguageModelError,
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
		extensions: {
			getExtension: () => (gitRepo ? { isActive: true, exports: { getAPI: () => ({ repositories: [gitRepo], getRepository: () => gitRepo }) } } : undefined),
		},
		Uri,
		workspace: {
			get isTrusted() {
				return workspaceTrusted;
			},
			workspaceFolders: [{ uri: { fsPath: "/repo" } }],
			getConfiguration: () => ({
				get: <T>(key: string, defaultValue?: T): T => (configValues.has(key) ? (configValues.get(key) as T) : (defaultValue as T)),
				inspect: (key: string) => inspectValues.get(key),
				update: async (key: string, value: unknown) => {
					configValues.set(key, value);
				},
			}),
			asRelativePath: (u: { fsPath?: string; path?: string }) => u.fsPath ?? u.path ?? "",
			openTextDocument: async (u: unknown) => u,
			fs: {
				readFile: async () => {
					if (fileContent === undefined) throw new Error("ENOENT");
					return new TextEncoder().encode(fileContent);
				},
				stat: async () => {
					if (fileContent === undefined) throw new Error("ENOENT");
					return {};
				},
				createDirectory: async () => {},
				writeFile: async (_uri: unknown, data: Uint8Array) => {
					writtenFiles.push(new TextDecoder().decode(data));
				},
			},
		},
		commands: {
			executeCommand: async (cmd: string, ...args: unknown[]) => {
				commandsExecuted.push({ cmd, args });
			},
		},
		window: {
			createOutputChannel: () => ({ appendLine: () => {}, show: () => {} }),
			createStatusBarItem: () => ({ text: "", tooltip: "", command: "", show: () => {}, hide: () => {} }),
			showTextDocument: async () => {},
			showQuickPick: async () => undefined,
			showInputBox: async () => undefined,
			showInformationMessage: async (msg: string) => {
				infoMessages.push(msg);
				return infoChoice;
			},
			showWarningMessage: async (msg: string) => {
				warningMessages.push(msg);
				return undefined;
			},
			showErrorMessage: async (msg: string) => {
				errorMessages.push(msg);
				return errorChoice;
			},
			setStatusBarMessage: () => {},
			withProgress: async (
				_opts: unknown,
				task: (p: { report: (m: unknown) => void }, token: { isCancellationRequested: boolean; onCancellationRequested: () => { dispose: () => void } }) => Promise<unknown>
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

import type * as vscode from "vscode";
import { initRuntime } from "../src/core/runtime";
import type { GitRepository } from "../src/git/client";
import {
	cancelCommit,
	completeText,
	completeWithRetry,
	editCommitInstructions,
	generateCommitMessage,
	loadCommitInstructions,
	reportCommitError,
	resolveEmoji,
	restoreCommitMessage,
	withCommitBusy,
} from "../src/git/commit-service";

function makeModel(responses: string[]) {
	let idx = 0;
	return {
		id: "m1",
		name: "Model m1",
		vendor: "copilot",
		family: "gpt",
		sendRequest: async () => ({
			text: (async function* () {
				yield responses[idx++] ?? "";
			})(),
		}),
	};
}

const baseRepo = { rootUri: { fsPath: "/repo" } } as unknown as GitRepository;

describe("git/commit-service", () => {
	beforeEach(() => {
		configValues.clear();
		inspectValues.clear();
		commandsExecuted.length = 0;
		infoMessages.length = 0;
		warningMessages.length = 0;
		errorMessages.length = 0;
		writtenFiles.length = 0;
		workspaceTrusted = true;
		fileContent = undefined;
		gitRepo = undefined;
		infoChoice = undefined;
		errorChoice = undefined;
		lmModels = undefined;
		initRuntime({
			globalState: { get: () => undefined, update: async () => {} },
			secrets: { get: async () => undefined, store: async () => {}, delete: async () => {} },
			subscriptions: [],
		} as unknown as vscode.ExtensionContext);
	});

	it("resolveEmoji respeita on, off, legado useEmoji e auto", () => {
		configValues.set("commit.emoji", "on");
		configValues.set("commit.emojiPosition", "beforeType");
		expect(resolveEmoji([])).toEqual({ useEmoji: true, emojiPosition: "beforeType" });

		configValues.set("commit.emoji", "off");
		expect(resolveEmoji(["✨ feat: a", "🐛 fix: b", "🔧 chore: c"])).toEqual({ useEmoji: false, emojiPosition: "beforeType" });

		configValues.clear();
		inspectValues.set("commit.useEmoji", { globalValue: false });
		configValues.set("commit.useEmoji", false);
		expect(resolveEmoji(["✨ feat: a", "🐛 fix: b", "🔧 chore: c"])).toEqual({ useEmoji: false, emojiPosition: "afterColon" });

		configValues.clear();
		inspectValues.clear();
		expect(resolveEmoji(["✨ feat: a", "🐛 fix: b", "🔧 chore: c"])).toEqual({ useEmoji: true, emojiPosition: "beforeType" });
	});

	it("loadCommitInstructions combina inline e arquivo apenas em workspaces confiáveis", async () => {
		configValues.set("commit.instructions", "Regra inline");
		configValues.set("commit.instructionsFile", ".codelensAi/commit.md");
		fileContent = "Regra do arquivo";

		expect(await loadCommitInstructions(baseRepo)).toBe("Regra inline\n\nRegra do arquivo");

		workspaceTrusted = false;
		expect(await loadCommitInstructions(baseRepo)).toBe("Regra inline");

		workspaceTrusted = true;
		configValues.set("commit.instructionsFile", "../segredo.md");
		expect(await loadCommitInstructions(baseRepo)).toBe("Regra inline");
	});

	it("withCommitBusy impede execução concorrente e cancelCommit cancela o token ativo", async () => {
		let cancelledDuringRun = false;
		await withCommitBusy(async (token) => {
			const concurrent = await withCommitBusy(async () => "segundo");
			expect(concurrent).toBeUndefined();
			cancelCommit();
			cancelledDuringRun = token.isCancellationRequested;
		});

		expect(cancelledDuringRun).toBe(true);
		expect(infoMessages).toHaveLength(1);
		expect(commandsExecuted.filter((c) => c.cmd === "setContext").map((c) => c.args[1])).toEqual([true, false]);
	});

	it("completeWithRetry tenta novamente em JSON inválido e retorna resultado válido", async () => {
		lmModels = [makeModel(["nao e json", '{"ok":true}'])];
		const res = await completeWithRetry({
			prompt: "p",
			title: "t",
			override: { provider: "copilot" },
			parse: (text) => (text.includes('"ok":true') ? true : undefined),
			maxAttempts: 2,
			progress: { report: () => {} },
			token: { isCancellationRequested: false, onCancellationRequested: () => ({ dispose: () => {} }) } as unknown as vscode.CancellationToken,
			providerName: "GitHub Copilot",
		});
		expect(res?.value).toBe(true);
		expect(res?.attempts).toBe(2);
	});

	it("generateCommitMessage gera mensagem a partir do diff staged e detecta atomicWarning", async () => {
		lmModels = [
			makeModel([
				JSON.stringify({
					type: "feat",
					scope: "core",
					subject: "adicionar recurso",
					breaking: true,
					breakingDescription: "muda API",
					atomicWarning: "mistura feat e refactor",
				}),
			]),
		];
		const repo = {
			rootUri: { fsPath: "/repo" },
			inputBox: { value: "" },
			state: { indexChanges: [{ uri: { fsPath: "/repo/a.ts" } }], workingTreeChanges: [], untrackedChanges: [], HEAD: { name: "feat/T-1" } },
			diff: async () => "diff --git a/a.ts b/a.ts\n+const a = 1;\n",
			log: async () => [{ message: "feat: prev" }],
		};
		gitRepo = repo;
		const splitSpy = vi.fn(async () => {});
		infoChoice = "Dividir em commits";

		await generateCommitMessage(undefined, splitSpy);
		expect(repo.inputBox.value).toContain("feat(core)!: adicionar recurso");
		expect(repo.inputBox.value).toContain("BREAKING CHANGE: muda API");
		expect(splitSpy).toHaveBeenCalledTimes(1);
	});

	it("generateCommitMessage trata ausência de alterações e diff vazio", async () => {
		gitRepo = {
			rootUri: { fsPath: "/repo" },
			inputBox: { value: "" },
			state: { indexChanges: [], workingTreeChanges: [], untrackedChanges: [] },
			diff: async () => "",
			log: async () => [],
		};
		await generateCommitMessage(undefined, async () => {});
		expect(infoMessages[0]).toContain("não há alterações");

		lmModels = [makeModel(["{}"])];
		(gitRepo as { state: { indexChanges: unknown[] } }).state.indexChanges = [{ uri: { fsPath: "/repo/a.ts" } }];
		await generateCommitMessage(undefined, async () => {});
		expect(infoMessages[1]).toContain("diff está vazio");
	});

	it("reportCommitError oferece retry e editCommitInstructions cria template quando ausente", async () => {
		const retry = vi.fn(async () => {});
		errorChoice = "Tentar novamente";
		await reportCommitError(new Error("falha"), "copilot", retry);
		expect(retry).toHaveBeenCalledTimes(1);

		await editCommitInstructions();
		expect(writtenFiles).toHaveLength(1);
		expect(writtenFiles[0]).toContain("Instruções de commit deste projeto");
	});

	it("generateCommitMessage cobre alterações não preparadas, substituição de mensagem e fallback sem JSON", async () => {
		const repo = {
			rootUri: { fsPath: "/repo" },
			inputBox: { value: "mensagem antiga" },
			state: {
				indexChanges: [],
				workingTreeChanges: [{ uri: { fsPath: "/repo/a.ts" } }],
				untrackedChanges: [{ uri: { fsPath: "/repo/b.ts" } }],
			},
			diff: async () => "diff --git a/a.ts b/a.ts\n+const x = 1;\n",
			log: async () => [],
		};
		gitRepo = repo;
		lmModels = [makeModel(["feat: fallback sem json", "feat: fallback sem json", "feat: fallback sem json"])];
		configValues.set("commit.maxAttempts", 1);
		infoChoice = "Gerar";

		await generateCommitMessage(undefined, async () => {});
		expect(warningMessages.some((m) => m.includes("não devolveu o formato esperado"))).toBe(true);

		infoChoice = "Substituir";
		await generateCommitMessage({ id: "workingTree" }, async () => {});
		expect(repo.inputBox.value).toBe("feat: fallback sem json");
	});

	it("reportCommitError oferece definir chave, escolher modelo e trocar provedor", async () => {
		const retry = vi.fn(async () => {});
		errorChoice = "Escolher provedor de IA";
		await reportCommitError(new Error("err"), "copilot", retry);
		expect(errorMessages.length).toBeGreaterThan(0);

		errorChoice = "Ver log";
		await reportCommitError(new Error("err"), "openai", retry);
	});

	it("completeWithRetry faz retry com sleep em erro transitório e respeita cancelamento", async () => {
		vi.useFakeTimers();
		try {
			let calls = 0;
			lmModels = [
				{
					id: "m1",
					name: "Model m1",
					vendor: "copilot",
					family: "gpt",
					sendRequest: async () => {
						calls++;
						if (calls === 1) throw new Error("ECONNRESET");
						return {
							text: (async function* () {
								yield '{"ok":true}';
							})(),
						};
					},
				},
			];
			const promise = completeWithRetry({
				prompt: "p",
				title: "t",
				override: { provider: "copilot" },
				parse: (text) => (text.includes('"ok":true') ? true : undefined),
				maxAttempts: 2,
				progress: { report: () => {} },
				token: { isCancellationRequested: false, onCancellationRequested: () => ({ dispose: () => {} }) } as unknown as vscode.CancellationToken,
				providerName: "GitHub Copilot",
			});
			await vi.advanceTimersByTimeAsync(1500);
			const res = await promise;
			expect(res?.value).toBe(true);
			expect(calls).toBe(2);
		} finally {
			vi.useRealTimers();
		}
	});

	it("generateCommitMessage trata erro do modelo e editCommitInstructions trata sem pasta aberta", async () => {
		const repo = {
			rootUri: { fsPath: "/repo" },
			inputBox: { value: "" },
			state: { indexChanges: [{ uri: { fsPath: "/repo/a.ts" } }], workingTreeChanges: [], untrackedChanges: [] },
			diff: async () => "diff --git a/a.ts b/a.ts\n+1\n",
			log: async () => [],
		};
		gitRepo = repo;
		lmModels = [
			{
				id: "m1",
				name: "Model m1",
				vendor: "copilot",
				family: "gpt",
				sendRequest: async () => {
					throw new Error("auth failed");
				},
			},
		];
		errorChoice = undefined;
		await generateCommitMessage(undefined, async () => {});
		expect(errorMessages.some((m) => m.includes("não consegui gerar o commit"))).toBe(true);

		// mensagem vazia após fallback
		lmModels = [makeModel(["   "])];
		configValues.set("commit.maxAttempts", 1);
		await generateCommitMessage(undefined, async () => {});
		expect(warningMessages.some((m) => m.includes("mensagem vazia"))).toBe(true);

		// reportCommitError com botões de API
		const { ProviderError } = await import("../src/utils/providers");
		errorChoice = "Definir chave de API";
		await reportCommitError(new ProviderError("bad key", "auth"), "openai", async () => {});
		errorChoice = "Escolher modelo";
		await reportCommitError(new ProviderError("bad model", "model"), "openai", async () => {});
	});

	it("restoreCommitMessage cobre histórico vazio, seleção e confirmação de substituição", async () => {
		const vscodeMod = await import("vscode");
		const stateStore = new Map<string, unknown>();
		initRuntime({
			globalState: {
				get: (k: string) => stateStore.get(k),
				update: async (k: string, v: unknown) => {
					stateStore.set(k, v);
				},
			},
			secrets: { get: async () => undefined, store: async () => {}, delete: async () => {} },
			subscriptions: [],
		} as unknown as vscode.ExtensionContext);

		const repo = {
			rootUri: { fsPath: "/repo" },
			inputBox: { value: "existente" },
			state: { indexChanges: [], workingTreeChanges: [], untrackedChanges: [] },
		};
		gitRepo = repo;

		// histórico vazio
		await restoreCommitMessage();
		expect(infoMessages.some((m) => m.includes("não há mensagens de commit no histórico"))).toBe(true);

		// salva uma mensagem e restaura confirmando substituição
		const { saveCommitHistory } = await import("../src/git/commit-history");
		const rt = (await import("../src/core/runtime")).getRuntime();
		await saveCommitHistory(rt.state, "/repo", {
			message: "feat: restaurada\n\n- motivo A",
			label: "Copilot",
			createdAt: Date.now(),
		});

		const prevPick = vscodeMod.window.showQuickPick;
		(vscodeMod.window as unknown as { showQuickPick: unknown }).showQuickPick = async (items: Array<{ entry: unknown }>) => items[0];
		try {
			infoChoice = "Cancelar";
			await restoreCommitMessage();
			expect(repo.inputBox.value).toBe("existente");

			infoChoice = "Substituir";
			await restoreCommitMessage();
			expect(repo.inputBox.value).toBe("feat: restaurada\n\n- motivo A");
		} finally {
			(vscodeMod.window as unknown as { showQuickPick: unknown }).showQuickPick = prevPick;
		}
	});

	it("completeText alterna para fallbackProvider em erro elegível e onSplitCommits captura erro", async () => {
		const { ProviderError } = await import("../src/utils/providers");
		configValues.set("fallbackProvider", "copilot");
		configValues.set("fallbackModel", "m1");
		configValues.set("providers", { openai: { model: "gpt-4o" } });
		lmModels = [makeModel(["ok via fallback"])];

		const prevFetch = globalThis.fetch;
		vi.stubGlobal("fetch", async () => ({
			ok: false,
			status: 429,
			text: async () => '{"error":{"message":"Quota exceeded"}}',
		}));
		const rt = (await import("../src/core/runtime")).getRuntime();
		const prevSecrets = rt.secrets;
		(rt as unknown as { secrets: unknown }).secrets = {
			get: async () => "sk-test",
			store: async () => {},
			delete: async () => {},
		};
		try {
			const res = await completeText("p", "t", { provider: "openai", model: "gpt-4o" });
			expect(res?.text).toBe("ok via fallback");
		} finally {
			vi.stubGlobal("fetch", prevFetch);
			(rt as unknown as { secrets: unknown }).secrets = prevSecrets;
		}

		// atomicWarning com falha no onSplitCommits
		configValues.delete("fallbackProvider");
		lmModels = [
			makeModel([
				JSON.stringify({
					type: "feat",
					subject: "add x",
					breaking: false,
					atomicWarning: "mistura assuntos",
				}),
			]),
		];
		gitRepo = {
			rootUri: { fsPath: "/repo" },
			inputBox: { value: "" },
			state: { indexChanges: [{ uri: { fsPath: "/repo/a.ts" } }], workingTreeChanges: [], untrackedChanges: [] },
			diff: async () => "diff --git a/a.ts b/a.ts\n+1\n",
			log: async () => [],
		};
		infoChoice = "Dividir em commits";
		await generateCommitMessage(undefined, async () => {
			throw new ProviderError("erro ao dividir", "http", 500);
		});
		await new Promise((r) => setTimeout(r, 10));
		expect(errorMessages.some((m) => m.includes("não consegui dividir em commits"))).toBe(true);
	});

	it("editCommitInstructions avisa quando não há pasta aberta", async () => {
		const { editCommitInstructions } = await import("../src/git/commit-service");
		const vscodeMod = await import("vscode");
		const ws = vscodeMod.workspace as unknown as { workspaceFolders: unknown };
		const prevFolders = ws.workspaceFolders;
		ws.workspaceFolders = undefined;
		try {
			await editCommitInstructions();
			expect(warningMessages.some((m) => m.includes("abra uma pasta"))).toBe(true);
		} finally {
			ws.workspaceFolders = prevFolders;
		}
	});
});
