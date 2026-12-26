import * as assert from "node:assert/strict";
import { beforeEach, describe, it, vi } from "vitest";

const configValues = new Map<string, unknown>();
const appliedEdits: Array<{ uri: string; range: { start: { line: number; character: number }; end: { line: number; character: number } }; text: string }> = [];
const openedDocs: Array<{ language: string; content: string }> = [];
const warnings: string[] = [];
const statusMessages: string[] = [];
let diffChoice: string | undefined = "Aplicar";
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
		},
		workspace: {
			getConfiguration: () => ({
				get: <T>(key: string, defaultValue?: T): T => (configValues.has(key) ? (configValues.get(key) as T) : (defaultValue as T)),
			}),
			openTextDocument: async (arg: { language: string; content: string } | { toString: () => string }) => {
				if ("content" in arg) {
					openedDocs.push(arg);
					return arg;
				}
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

		const chatPrep = await prepare(job);
		assert.equal(chatPrep, undefined);

		const apiPrep = await prepare(job, { api: true });
		assert.ok(apiPrep);
		assert.equal(apiPrep.type, "newFile");
		assert.ok(apiPrep.basePrompt.startsWith("API typescript src/sample.ts greet borda\n"));
		assert.ok(apiPrep.basePrompt.includes("function greet()"));
	});

	it("applyEdit respeita CRLF e inserção pura", async () => {
		const doc = setDoc(["a", "b"], { eol: vscode.EndOfLine.CRLF });
		await applyEdit(doc, { start: 1, end: 0, text: "x\ny" });
		assert.equal(appliedEdits.length, 1);
		assert.equal(appliedEdits[0].text, "x\r\ny\r\n");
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
		const outcome = await deliver(prepared, "it('works', () => {});");
		assert.equal(outcome, "opened");
		assert.equal(openedDocs[0].content, "it('works', () => {});");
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
		const outcome = await deliver(prepared, "function f() { return 2; }");
		assert.equal(outcome, "stale");
		assert.equal(appliedEdits.length, 0);
		assert.equal(warnings.length, 1);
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
		const outcome = await deliver(prepared, "function f() { return 2; }");
		assert.equal(outcome, "discarded");
		assert.equal(appliedEdits.length, 0);
		assert.equal(new ProposalProvider().provideTextDocumentContent(vscode.Uri.from({ scheme: "codelens-ai", path: "/none" })), "");
	});
});
