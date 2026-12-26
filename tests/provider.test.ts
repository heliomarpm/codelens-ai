import { beforeEach, describe, expect, it, vi } from "vitest";

const configValues = new Map<string, unknown>();
let mockedSymbols: unknown[] | undefined = [];
let matchTestFile = false;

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
		constructor(startLine: number, startCharacter: number, endLine: number, endCharacter: number) {
			this.start = new Position(startLine, startCharacter);
			this.end = new Position(endLine, endCharacter);
		}
	}
	class CodeLens {
		constructor(
			public readonly range: Range,
			public readonly command?: { title: string; command: string; arguments?: unknown[]; tooltip?: string }
		) {}
	}
	const SymbolKind = {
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
	};
	return {
		EventEmitter,
		Position,
		Range,
		CodeLens,
		SymbolKind,
		workspace: {
			getConfiguration: () => ({
				get: <T>(key: string, defaultValue?: T): T => (configValues.has(key) ? (configValues.get(key) as T) : (defaultValue as T)),
			}),
		},
		commands: {
			executeCommand: async () => mockedSymbols,
		},
		languages: {
			match: () => (matchTestFile ? 1 : 0),
		},
	};
});

import * as vscode from "vscode";
import { CodeLensAiProvider } from "../src/core/provider";

function makeDoc(languageId: string, lines: string[]) {
	return {
		languageId,
		uri: { path: "/file.ts", toString: () => "file:///file.ts" },
		getText: () => lines.join("\n"),
	} as unknown as vscode.TextDocument;
}

const token = { isCancellationRequested: false } as vscode.CancellationToken;

describe("core/provider", () => {
	beforeEach(() => {
		configValues.clear();
		mockedSymbols = [];
		matchTestFile = false;
		configValues.set("enabled", true);
		configValues.set("languages", ["typescript"]);
		configValues.set("symbolKinds", ["Class", "Function", "Method"]);
		configValues.set("minLines", 3);
		configValues.set("testFilePatterns", ["**/*.test.ts"]);
		configValues.set("actions", [
			{ id: "refactor", title: "Refatorar", prompt: "p" },
			{ id: "test", title: "Testes", prompt: "p", hideInTests: true },
			{ id: "review", title: "Revisar", prompt: "p", more: true },
		]);
	});

	it("retorna vazio quando desabilitado ou linguagem não configurada", async () => {
		const provider = new CodeLensAiProvider();
		configValues.set("enabled", false);
		expect(await provider.provideCodeLenses(makeDoc("typescript", ["a", "b", "c"]), token)).toEqual([]);

		configValues.set("enabled", true);
		expect(await provider.provideCodeLenses(makeDoc("ruby", ["a", "b", "c"]), token)).toEqual([]);
	});

	it("gera lenses para função arrow, agrupa more e deduplica símbolos", async () => {
		const lines = ["export const calc = (x: number) => {", "  const y = x * 2;", "  return y;", "};"];
		const sym = {
			name: "calc",
			kind: vscode.SymbolKind.Constant,
			range: new vscode.Range(0, 0, 3, 2),
			selectionRange: new vscode.Range(0, 13, 0, 17),
			children: [],
		};
		mockedSymbols = [sym, sym];

		const provider = new CodeLensAiProvider();
		const lenses = await provider.provideCodeLenses(makeDoc("typescript", lines), token);
		expect(lenses.map((l) => l.command?.title)).toEqual(["Refatorar", "Testes", "Mais…"]);
	});

	it("esconde ações com hideInTests em arquivos de teste", async () => {
		matchTestFile = true;
		const lines = ["function myHelper() {", "  const a = 1;", "  return a;", "}"];
		mockedSymbols = [
			{
				name: "myHelper",
				kind: vscode.SymbolKind.Function,
				range: new vscode.Range(0, 0, 3, 1),
				selectionRange: new vscode.Range(0, 9, 0, 17),
				children: [],
			},
		];

		const provider = new CodeLensAiProvider();
		const lenses = await provider.provideCodeLenses(makeDoc("typescript", lines), token);
		expect(lenses.map((l) => l.command?.title)).toEqual(["Refatorar", "Mais…"]);
	});

	it("ignora símbolos com menos linhas que minLines", async () => {
		const lines = ["function tiny() {", "  return 1;", "}"];
		mockedSymbols = [
			{
				name: "tiny",
				kind: vscode.SymbolKind.Function,
				range: new vscode.Range(0, 0, 1, 1),
				selectionRange: new vscode.Range(0, 9, 0, 13),
				children: [],
			},
		];

		const provider = new CodeLensAiProvider();
		const lenses = await provider.provideCodeLenses(makeDoc("typescript", lines), token);
		expect(lenses).toHaveLength(0);
	});

	it("reconhece objeto-contêiner e desce em métodos filhos", async () => {
		const lines = [
			"export const Service = {",
			"  run(x: number) {",
			"    const y = x + 1;",
			"    return y;",
			"  },",
			"};",
		];
		mockedSymbols = [
			{
				name: "Service",
				kind: vscode.SymbolKind.Constant,
				range: new vscode.Range(0, 0, 5, 2),
				selectionRange: new vscode.Range(0, 13, 0, 20),
				children: [
					{
						name: "run",
						kind: vscode.SymbolKind.Method,
						range: new vscode.Range(1, 2, 4, 3),
						selectionRange: new vscode.Range(1, 2, 1, 5),
						children: [],
					},
				],
			},
		];

		const provider = new CodeLensAiProvider();
		const lenses = await provider.provideCodeLenses(makeDoc("typescript", lines), token);
		expect(lenses.map((l) => l.command?.title)).toEqual(["Refatorar", "Testes", "Mais…"]);
	});
});
