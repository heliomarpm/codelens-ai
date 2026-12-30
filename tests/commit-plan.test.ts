import { beforeEach, describe, expect, it, vi } from "vitest";

const configValues = new Map<string, unknown>();
const warningMessages: string[] = [];
const infoMessages: string[] = [];
const errorMessages: string[] = [];
const executedCommands: string[] = [];
let gitRepo: unknown;
let warningChoice: string | undefined;
let infoChoice: string | undefined;
let errorChoice: string | undefined;
let lmModels: Array<{ id: string; name: string; vendor: string; family: string; sendRequest: () => Promise<{ text: AsyncIterable<string> }> }> | undefined;
let openedPlanContent = "";
let planDocUri = "untitled:plan-1";

const { execFileMock } = vi.hoisted(() => ({
	execFileMock: vi.fn((_cmd: string, args: string[], _opts: unknown, cb: (err: Error | null, stdout: string, stderr: string) => void) => {
		if (args[0] === "rev-parse" && args.includes("HEAD")) {
			cb(null, "abc123\n", "");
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
	class Position {
		constructor(
			public readonly line: number,
			public readonly character: number
		) {}
	}
	class Range {
		public readonly start: Position;
		public readonly end: Position;
		constructor(startLine: number, startCharacter: number, endLine: number, endCharacter: number) {
			this.start = new Position(startLine, startCharacter);
			this.end = new Position(endLine, endCharacter);
		}
	}
	class CodeLens {
		constructor(
			public readonly range: Range,
			public readonly command?: { title: string; command: string; arguments?: unknown[] }
		) {}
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
		Position,
		Range,
		CodeLens,
		LanguageModelError,
		StatusBarAlignment: { Left: 1, Right: 2 },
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
			getExtension: () =>
				gitRepo ? { isActive: true, exports: { getAPI: () => ({ git: { path: "git" }, repositories: [gitRepo], getRepository: () => gitRepo }) } } : undefined,
		},
		Uri,
		workspace: {
			isTrusted: true,
			getConfiguration: () => ({
				get: <T>(key: string, defaultValue?: T): T => (configValues.has(key) ? (configValues.get(key) as T) : (defaultValue as T)),
				inspect: () => undefined,
			}),
			fs: {
				readFile: async () => new TextEncoder().encode("export const x = 1;"),
			},
			openTextDocument: async (arg: { content?: string; toString?: () => string }) => {
				if (arg.content !== undefined) {
					openedPlanContent = arg.content;
					return { uri: { toString: () => planDocUri }, getText: () => openedPlanContent };
				}
				return { uri: arg, getText: () => openedPlanContent };
			},
		},
		window: {
			createOutputChannel: () => ({ appendLine: () => {}, show: () => {} }),
			createStatusBarItem: () => ({ text: "", tooltip: "", command: "", show: () => {}, hide: () => {} }),
			showTextDocument: async () => {},
			showWarningMessage: async (msg: string) => {
				warningMessages.push(msg);
				return warningChoice;
			},
			showErrorMessage: async (msg: string) => {
				errorMessages.push(msg);
				return errorChoice;
			},
			showInformationMessage: async (msg: string) => {
				infoMessages.push(msg);
				return infoChoice;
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
		commands: {
			executeCommand: async (cmd: string) => {
				executedCommands.push(cmd);
			},
		},
	};
});

import type * as vscode from "vscode";
import { PLAN_MARK } from "../src/commands/commit";
import { initRuntime } from "../src/core/runtime";
import { applyPlan, discardPlan, PlanLensProvider, splitCommits } from "../src/git/commit-plan";

function makeModel(response: string) {
	return {
		id: "m1",
		name: "Model m1",
		vendor: "copilot",
		family: "gpt",
		sendRequest: async () => ({
			text: (async function* () {
				yield response;
			})(),
		}),
	};
}

describe("git/commit-plan", () => {
	beforeEach(() => {
		configValues.clear();
		warningMessages.length = 0;
		infoMessages.length = 0;
		errorMessages.length = 0;
		executedCommands.length = 0;
		warningChoice = undefined;
		infoChoice = undefined;
		openedPlanContent = "";
		gitRepo = undefined;
		lmModels = undefined;
		execFileMock.mockClear();
		initRuntime({
			globalState: { get: () => undefined, update: async () => {} },
			secrets: { get: async () => undefined, store: async () => {}, delete: async () => {} },
			subscriptions: [],
		} as unknown as vscode.ExtensionContext);
	});

	it("PlanLensProvider retorna vazio para documentos sem PLAN_MARK ou sem plano ativo", () => {
		const provider = new PlanLensProvider();
		const plainDoc = { uri: { toString: () => "untitled:Untitled-1" }, getText: () => "# Documento comum" } as unknown as vscode.TextDocument;
		expect(provider.provideCodeLenses(plainDoc)).toEqual([]);

		const unmarkedPlan = {
			uri: { toString: () => "untitled:Untitled-2" },
			getText: () => `${PLAN_MARK}\n=== COMMIT 1 ===\n[arquivos]\na.ts\n[mensagem]\nfeat: a`,
		} as unknown as vscode.TextDocument;
		expect(provider.provideCodeLenses(unmarkedPlan)).toEqual([]);
	});

	it("splitCommits bloqueia merge/rebase e arquivos apenas de segredo", async () => {
		gitRepo = {
			rootUri: { fsPath: "/repo" },
			state: { indexChanges: [], workingTreeChanges: [], untrackedChanges: [], mergeChanges: [{}] },
		};
		await splitCommits();
		expect(warningMessages[0]).toContain("merge ou rebase");

		gitRepo = {
			rootUri: { fsPath: "/repo" },
			state: { indexChanges: [], workingTreeChanges: [{ uri: { fsPath: "/repo/.env" }, status: 5 }], untrackedChanges: [] },
		};
		await splitCommits();
		expect(infoMessages[0]).toContain("segredos");
	});

	it("splitCommits gera plano, PlanLensProvider exibe ações e applyPlan cria commits com desfazer", async () => {
		planDocUri = "untitled:plan-active";
		lmModels = [
			makeModel(
				JSON.stringify({
					commits: [{ files: ["a.ts", "b.ts"], type: "feat", subject: "add ab", breaking: false }],
				})
			),
		];
		gitRepo = {
			rootUri: { fsPath: "/repo" },
			state: {
				indexChanges: [],
				workingTreeChanges: [{ uri: { fsPath: "/repo/a.ts" }, status: 5 }],
				untrackedChanges: [{ uri: { fsPath: "/repo/b.ts" }, status: 7 }],
				HEAD: { name: "feat/T-42" },
			},
			diff: async () => "diff --git a/a.ts b/a.ts\n+const a = 1;\n",
			log: async () => [{ message: "feat: prev" }],
			status: async () => {},
		};

		await splitCommits();
		expect(openedPlanContent).toContain(PLAN_MARK);
		expect(openedPlanContent).toContain("feat: add ab");

		const lenses = new PlanLensProvider().provideCodeLenses({
			uri: { toString: () => planDocUri },
			getText: () => openedPlanContent,
		} as unknown as vscode.TextDocument);
		expect(lenses.map((l) => l.command?.title)).toEqual(["$(check) Criar 1 commit", "$(close) Descartar"]);

		warningChoice = "Criar commits";
		infoChoice = "Desfazer";
		await applyPlan({ toString: () => planDocUri } as unknown as vscode.Uri);
		expect(execFileMock).toHaveBeenCalled();
	});

	it("applyPlan valida erros e plano expirado; discardPlan fecha editor", async () => {
		await applyPlan({ toString: () => "untitled:expirado" } as unknown as vscode.Uri);
		expect(warningMessages.some((m) => m.includes("não está mais ativo"))).toBe(true);

		await discardPlan({ toString: () => "untitled:descarte" } as unknown as vscode.Uri);
		expect(executedCommands).toContain("workbench.action.revertAndCloseActiveEditor");
	});

	it("splitCommits cobre >300 arquivos e confirmação de arquivos staged", async () => {
		const many = Array.from({ length: 301 }, (_, i) => ({ uri: { fsPath: `/repo/f${i}.ts` }, status: 5 }));
		gitRepo = {
			rootUri: { fsPath: "/repo" },
			state: { indexChanges: [], workingTreeChanges: many, untrackedChanges: [] },
		};
		await splitCommits();
		expect(warningMessages.some((m) => m.includes("301 arquivos"))).toBe(true);

		gitRepo = {
			rootUri: { fsPath: "/repo" },
			state: { indexChanges: [{ uri: { fsPath: "/repo/a.ts" }, status: 5 }], workingTreeChanges: [], untrackedChanges: [] },
		};
		warningChoice = undefined;
		await splitCommits();
		expect(warningMessages.some((m) => m.includes("Já existem arquivos preparados"))).toBe(true);
	});

	it("applyPlan detecta erros de validação no documento e falha do git", async () => {
		planDocUri = "untitled:plan-err";
		lmModels = [makeModel(JSON.stringify({ commits: [{ files: ["a.ts"], type: "feat", subject: "add a", breaking: false }] }))];
		gitRepo = {
			rootUri: { fsPath: "/repo" },
			state: { indexChanges: [], workingTreeChanges: [{ uri: { fsPath: "/repo/a.ts" }, status: 5 }], untrackedChanges: [] },
			diff: async () => "diff --git a/a.ts b/a.ts\n+1\n",
			log: async () => [],
			status: async () => {},
		};
		await splitCommits();

		// altera conteúdo para incluir arquivo inválido
		openedPlanContent = `${PLAN_MARK}\n=== COMMIT 1 ===\n[arquivos]\ninexistente.ts\n[mensagem]\nfeat: x\n`;
		await applyPlan({ toString: () => planDocUri } as unknown as vscode.Uri);
		expect(errorMessages.some((m) => m.includes("corrija o plano"))).toBe(true);

		// falha ao executar git commit
		openedPlanContent = `${PLAN_MARK}\n=== COMMIT 1 ===\n[arquivos]\na.ts\n[mensagem]\nfeat: a\n`;
		warningChoice = "Criar commits";
		execFileMock.mockImplementationOnce((_c: string, _a: string[], _o: unknown, cb: (e: Error | null, s: string, se: string) => void) => cb(null, "abc\n", ""));
		execFileMock.mockImplementationOnce((_c: string, _a: string[], _o: unknown, cb: (e: Error | null, s: string, se: string) => void) =>
			cb(new Error("hook failed"), "", "hook failed")
		);
		await applyPlan({ toString: () => planDocUri } as unknown as vscode.Uri);
		expect(errorMessages.some((m) => m.includes("falhou"))).toBe(true);
	});

	it("splitCommits trata erro do modelo e applyPlan avisa se HEAD mudou ao desfazer", async () => {
		lmModels = [makeModel("sem json")];
		configValues.set("commit.maxAttempts", 1);
		gitRepo = {
			rootUri: { fsPath: "/repo" },
			state: { indexChanges: [], workingTreeChanges: [{ uri: { fsPath: "/repo/a.ts" }, status: 5 }], untrackedChanges: [] },
			diff: async () => "diff --git a/a.ts b/a.ts\n+1\n",
			log: async () => [],
			status: async () => {},
		};
		await splitCommits();
		expect(errorMessages.some((m) => m.includes("não consegui gerar o commit"))).toBe(true);

		planDocUri = "untitled:plan-undo";
		lmModels = [makeModel(JSON.stringify({ commits: [{ files: ["a.ts"], type: "feat", subject: "add a", breaking: false }] }))];
		await splitCommits();

		warningChoice = "Criar commits";
		infoChoice = "Desfazer";
		let revParseCount = 0;
		execFileMock.mockImplementation((_c: string, args: string[], _o: unknown, cb: (e: Error | null, s: string, se: string) => void) => {
			if (args[0] === "rev-parse") {
				revParseCount++;
				cb(null, revParseCount === 1 ? "head-1\n" : revParseCount === 2 ? "head-2\n" : "head-3\n", "");
				return;
			}
			cb(null, "", "");
		});
		await applyPlan({ toString: () => planDocUri } as unknown as vscode.Uri);
		await new Promise((resolve) => setTimeout(resolve, 10));
		expect(warningMessages.some((m) => m.includes("o histórico mudou"))).toBe(true);
	});

	it("applyPlan cobre repositório sem HEAD, Ver log na falha e erro ao desfazer", async () => {
		planDocUri = "untitled:plan-edge";
		lmModels = [makeModel(JSON.stringify({ commits: [{ files: ["a.ts"], type: "feat", subject: "add a", breaking: false }] }))];
		gitRepo = {
			rootUri: { fsPath: "/repo" },
			state: { indexChanges: [], workingTreeChanges: [{ uri: { fsPath: "/repo/a.ts" }, status: 5 }], untrackedChanges: [] },
			diff: async () => "diff --git a/a.ts b/a.ts\n+1\n",
			log: async () => [],
			status: async () => {},
		};
		await splitCommits();

		// sem HEAD (repositório inicial) + falha no commit + botão Ver log
		warningChoice = "Criar commits";
		errorChoice = "Ver log";
		execFileMock.mockImplementation((_c: string, args: string[], _o: unknown, cb: (e: Error | null, s: string, se: string) => void) => {
			if (args[0] === "rev-parse") {
				cb(new Error("no HEAD"), "", "no HEAD");
				return;
			}
			if (args[0] === "commit") {
				cb(new Error("fail"), "", "fail");
				return;
			}
			cb(null, "", "");
		});
		await applyPlan({ toString: () => planDocUri } as unknown as vscode.Uri);

		// erro ao desfazer (reset --soft falha)
		await splitCommits();
		infoChoice = "Desfazer";
		let revCalls = 0;
		execFileMock.mockImplementation((_c: string, args: string[], _o: unknown, cb: (e: Error | null, s: string, se: string) => void) => {
			if (args[0] === "rev-parse") {
				revCalls++;
				cb(null, revCalls === 1 ? "h1\n" : "h2\n", "");
				return;
			}
			if (args[0] === "reset" && args.includes("--soft")) {
				cb(new Error("reset failed"), "", "reset failed");
				return;
			}
			cb(null, "", "");
		});
		await applyPlan({ toString: () => planDocUri } as unknown as vscode.Uri);
		await new Promise((resolve) => setTimeout(resolve, 10));
		expect(errorMessages.some((m) => m.includes("não consegui desfazer"))).toBe(true);

		// repo.log rejeita silenciosamente durante splitCommits
		gitRepo = {
			rootUri: { fsPath: "/repo" },
			state: { indexChanges: [], workingTreeChanges: [{ uri: { fsPath: "/repo/a.ts" }, status: 5 }], untrackedChanges: [] },
			diff: async () => "diff --git a/a.ts b/a.ts\n+1\n",
			log: async () => {
				throw new Error("no log");
			},
			status: async () => {},
		};
		await splitCommits();
	});
});
