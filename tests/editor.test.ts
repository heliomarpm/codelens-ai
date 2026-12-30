import { beforeEach, describe, expect, it, vi } from "vitest";

const configValues = new Map<string, unknown>();
const appliedEdits: Array<{ uri: string; range: { start: { line: number; character: number }; end: { line: number; character: number } }; text: string }> = [];
const openedDocs: Array<{ language: string; content: string }> = [];
const warnings: string[] = [];
const statusMessages: string[] = [];
const createdDirs: string[] = [];
const writtenFiles: Array<{ uri: string; content: string }> = [];
const existingFiles = new Set<string>();
let workspaceFolders: Array<{ uri: { path: string; fsPath: string; toString: () => string } }> | undefined;
let diffChoice: string | undefined = "Aplicar";
let existingTestDoc: {
	uri: { path: string; toString: () => string };
	languageId: string;
	eol: number;
	version: number;
	lineCount: number;
	getText: () => string;
	lineAt: (n: number) => { text: string };
} | undefined;
let fakeDoc: {
	uri: { path: string; toString: () => string };
	languageId: string;
	eol: number;
	version: number;
	lineCount: number;
	getText: () => string;
	lineAt: (n: number) => { text: string };
};

vi.mock("vscode", () => {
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
	class WorkspaceEdit {
		replace(uri: { toString: () => string }, range: Range, text: string) {
			appliedEdits.push({ uri: uri.toString(), range, text });
		}
	}
	return {
		Position,
		Range,
		WorkspaceEdit,
		EndOfLine: { LF: 1, CRLF: 2 },
		ViewColumn: { Beside: 2 },
		Uri: {
			from: (parts: { scheme: string; path: string; query?: string }) => ({
				...parts,
				toString: () => `${parts.scheme}:${parts.path}${parts.query ? `?${parts.query}` : ""}`,
			}),
			joinPath: (base: { path: string }, ...parts: string[]) => {
				const joined = `${base.path.replace(/\/+$/, "")}/${parts.join("/")}`;
				return { path: joined, fsPath: joined, toString: () => `file://${joined}` };
			},
		},
		workspace: {
			get workspaceFolders() {
				return workspaceFolders;
			},
			getWorkspaceFolder: () => workspaceFolders?.[0],
			fs: {
				stat: async (uri: { path: string }) => {
					if (!existingFiles.has(uri.path)) throw new Error("ENOENT");
					return {};
				},
				readFile: async (uri: { path: string }) => {
					if (uri.path.endsWith("/package.json")) {
						return new TextEncoder().encode(JSON.stringify({ devDependencies: { vitest: "^5.0.0" } }));
					}
					throw new Error("ENOENT");
				},
				createDirectory: async (uri: { path: string }) => {
					createdDirs.push(uri.path);
				},
				writeFile: async (uri: { path: string }, bytes: Uint8Array) => {
					writtenFiles.push({ uri: uri.path, content: new TextDecoder().decode(bytes) });
					existingFiles.add(uri.path);
				},
			},
			getConfiguration: () => ({
				get: <T>(key: string, defaultValue?: T): T => (configValues.has(key) ? (configValues.get(key) as T) : (defaultValue as T)),
			}),
			openTextDocument: async (arg: { language: string; content: string } | { path?: string; toString: () => string }) => {
				if ("content" in arg) {
					openedDocs.push(arg);
					return arg;
				}
				if (existingTestDoc && arg.path && arg.path === existingTestDoc.uri.path) return existingTestDoc;
				return fakeDoc;
			},
			asRelativePath: (uri: { path: string }) => uri.path.replace(/^\//, ""),
			applyEdit: async () => true,
		},
		window: {
			showTextDocument: async () => {},
			showWarningMessage: (msg: string) => {
				warnings.push(msg);
				return Promise.resolve(undefined);
			},
			showInformationMessage: async () => diffChoice,
			setStatusBarMessage: (msg: string) => {
				statusMessages.push(msg);
			},
		},
		commands: {
			executeCommand: async () => {},
		},
	};
});

import * as vscode from "vscode";
import type { Job, Prepared } from "../src/core/types";
import { applyEdit, deliver, ProposalProvider, prepare } from "../src/execution/editor";

function setDoc(lines: string[], opts: { languageId?: string; eol?: number; version?: number } = {}) {
	fakeDoc = {
		uri: { path: "/src/sample.ts", toString: () => "file:///src/sample.ts" },
		languageId: opts.languageId ?? "typescript",
		eol: opts.eol ?? vscode.EndOfLine.LF,
		version: opts.version ?? 1,
		lineCount: lines.length,
		getText: () => lines.join(opts.eol === vscode.EndOfLine.CRLF ? "\r\n" : "\n"),
		lineAt: (n: number) => ({ text: lines[n] ?? "" }),
	};
	return fakeDoc as unknown as vscode.TextDocument;
}

describe("execution/editor", () => {
	beforeEach(() => {
		configValues.clear();
		appliedEdits.length = 0;
		openedDocs.length = 0;
		warnings.length = 0;
		statusMessages.length = 0;
		createdDirs.length = 0;
		writtenFiles.length = 0;
		existingFiles.clear();
		workspaceFolders = undefined;
		existingTestDoc = undefined;
		diffChoice = "Aplicar";
		configValues.set("applyMode", "apply");
	});

	it("prepare interpola placeholders e usa apiPrompt/apiType no modo API", async () => {
		setDoc(["function greet() {", "  return 'hi';", "}"]);
		const job: Job = {
			uri: fakeDoc.uri as unknown as vscode.Uri,
			sigLine: 0,
			endLine: 2,
			name: "greet",
			action: {
				id: "test",
				title: "Testes",
				type: "chat",
				prompt: "CHAT {{name}}",
				apiType: "newFile",
				apiPrompt: "API {{language}} {{file}} {{name}} {{input}}\n{{code}}",
			},
			input: "borda",
			at: Date.now(),
		};

		expect(await prepare(job)).toBeUndefined();

		const apiPrep = await prepare(job, { api: true });
		expect(apiPrep).toBeDefined();
		expect(apiPrep?.type).toBe("newFile");
		expect(apiPrep?.basePrompt.startsWith("API typescript src/sample.ts greet borda\n")).toBe(true);
		expect(apiPrep?.basePrompt).toContain("function greet()");
	});

	it("applyEdit respeita CRLF e inserção pura", async () => {
		const doc = setDoc(["a", "b"], { eol: vscode.EndOfLine.CRLF });
		await applyEdit(doc, { start: 1, end: 0, text: "x\ny" });
		expect(appliedEdits).toHaveLength(1);
		expect(appliedEdits[0].text).toBe("x\r\ny\r\n");
	});

	it("deliver abre novo documento para newFile", async () => {
		const doc = setDoc(["function f() {}"]);
		const prepared: Prepared = {
			job: {
				uri: fakeDoc.uri as unknown as vscode.Uri,
				sigLine: 0,
				endLine: 0,
				name: "f",
				action: { id: "test", title: "Testes", prompt: "" },
				at: Date.now(),
			},
			doc,
			lines: ["function f() {}"],
			top: 0,
			version: 1,
			basePrompt: "",
			type: "newFile",
		};
		expect(await deliver(prepared, "it('works', () => {});")).toBe("opened");
		expect(openedDocs[0].content).toBe("it('works', () => {});");
	});

	it("deliver bloqueia aplicação quando versão do documento mudou", async () => {
		const doc = setDoc(["function f() {", "  return 1;", "}"], { version: 2 });
		const prepared: Prepared = {
			job: {
				uri: fakeDoc.uri as unknown as vscode.Uri,
				sigLine: 0,
				endLine: 2,
				name: "f",
				action: { id: "refactor", title: "Refatorar", prompt: "" },
				at: Date.now(),
			},
			doc,
			lines: ["function f() {", "  return 1;", "}"],
			top: 0,
			version: 1,
			basePrompt: "",
			type: "replace",
		};
		expect(await deliver(prepared, "function f() { return 2; }")).toBe("stale");
		expect(appliedEdits).toHaveLength(0);
		expect(warnings).toHaveLength(1);
	});

	it("deliver suporta modo diff com descarte", async () => {
		configValues.set("applyMode", "diff");
		diffChoice = "Descartar";
		const doc = setDoc(["function f() {", "  return 1;", "}"]);
		const prepared: Prepared = {
			job: {
				uri: fakeDoc.uri as unknown as vscode.Uri,
				sigLine: 0,
				endLine: 2,
				name: "f",
				action: { id: "refactor", title: "Refatorar", prompt: "" },
				at: Date.now(),
			},
			doc,
			lines: ["function f() {", "  return 1;", "}"],
			top: 0,
			version: 1,
			basePrompt: "",
			type: "replace",
		};
		expect(await deliver(prepared, "function f() { return 2; }")).toBe("discarded");
		expect(appliedEdits).toHaveLength(0);
		expect(new ProposalProvider().provideTextDocumentContent(vscode.Uri.from({ scheme: "codelensAi", path: "/none" }))).toBe("");
	});

	it("deliver cria arquivo de teste no caminho padrão quando não existe no workspace", async () => {
		workspaceFolders = [{ uri: { path: "/ws", fsPath: "/ws", toString: () => "file:///ws" } }];
		const doc = setDoc(["export function sum(a: number, b: number) { return a + b; }"]);
		const prepared: Prepared = {
			job: {
				uri: fakeDoc.uri as unknown as vscode.Uri,
				sigLine: 0,
				endLine: 0,
				name: "sum",
				action: { id: "test", title: "Testes", prompt: "" },
				at: Date.now(),
			},
			doc,
			lines: ["export function sum(a: number, b: number) { return a + b; }"],
			top: 0,
			version: 1,
			basePrompt: "",
			type: "newFile",
		};

		expect(await deliver(prepared, "it('soma', () => {});")).toBe("opened");
		expect(createdDirs).toEqual(["/ws/tests"]);
		expect(writtenFiles).toEqual([{ uri: "/ws/tests/sample.test.ts", content: "it('soma', () => {});\n" }]);
	});

	it("deliver substitui arquivo de teste existente pelo arquivo completo atualizado e prepare inclui contexto", async () => {
		workspaceFolders = [{ uri: { path: "/ws", fsPath: "/ws", toString: () => "file:///ws" } }];
		existingFiles.add("/ws/tests/sample.test.ts");
		existingTestDoc = {
			uri: { path: "/ws/tests/sample.test.ts", toString: () => "file:///ws/tests/sample.test.ts" },
			languageId: "typescript",
			eol: vscode.EndOfLine.LF,
			version: 1,
			lineCount: 1,
			getText: () => "it('existente', () => {});",
			lineAt: () => ({ text: "it('existente', () => {});" }),
		};
		const doc = setDoc(["export function sum(a: number, b: number) { return a + b; }"]);
		const job: Job = {
			uri: fakeDoc.uri as unknown as vscode.Uri,
			sigLine: 0,
			endLine: 0,
			name: "sum",
			action: { id: "test", title: "Testes", type: "newFile", prompt: "Gere testes para {{name}}" },
			at: Date.now(),
		};

		const prep = await prepare(job, { api: true });
		expect(prep?.existingTestUri?.path).toBe("/ws/tests/sample.test.ts");
		expect(prep?.basePrompt).toContain("FRAMEWORK DE TESTES DETECTADO: Vitest");
		expect(prep?.basePrompt).toContain("ARQUIVO DE TESTES EXISTENTE");
		expect(prep?.basePrompt).toContain("NÃO duplique imports");
		expect(prep?.basePrompt).toContain("it('existente', () => {});");

		const updatedFile = "import { it } from 'vitest';\nit('existente', () => {});\nit('novo', () => {});";
		expect(await deliver(prep!, updatedFile)).toBe("applied");
		expect(appliedEdits).toHaveLength(1);
		expect(appliedEdits[0].uri).toBe("file:///ws/tests/sample.test.ts");
		expect(appliedEdits[0].text).toBe(`${updatedFile}\n`);
		expect(doc.lineCount).toBe(1);

		// modo diff em arquivo de teste existente (Descartar)
		configValues.set("applyMode", "diff");
		diffChoice = "Descartar";
		expect(await deliver(prep!, updatedFile)).toBe("discarded");
	});

	it("applyEdit cobre substituição até a última linha e no meio do documento", async () => {
		const doc = setDoc(["a", "b", "c"]);
		expect(await applyEdit(doc, { start: 0, end: 0, text: "a2" })).toBe(true);
		expect(appliedEdits[0].text).toBe("a2\n");
		expect(await applyEdit(doc, { start: 1, end: 5, text: "b2" })).toBe(true);
		expect(appliedEdits[1].text).toBe("b2");
	});

	it("prepare inclui imports reais do arquivo fonte ao gerar testes", async () => {
		workspaceFolders = [{ uri: { path: "/ws", fsPath: "/ws", toString: () => "file:///ws" } }];
		setDoc(['import { helper } from "./helper";', "", "export function sum(a: number, b: number) { return a + b; }"]);
		const job: Job = {
			uri: fakeDoc.uri as unknown as vscode.Uri,
			sigLine: 2,
			endLine: 2,
			name: "sum",
			action: { id: "test", title: "Testes", type: "newFile", prompt: "Gere testes para {{name}}" },
			at: Date.now(),
		};
		const prep = await prepare(job, { api: true });
		expect(prep?.basePrompt).toContain("IMPORTS REAIS DO ARQUIVO FONTE");
		expect(prep?.basePrompt).toContain('import { helper } from "./helper";');
	});
});
