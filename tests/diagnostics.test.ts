import { beforeEach, describe, expect, it, vi } from "vitest";

const configValues = new Map<string, unknown>();

vi.mock("vscode", () => {
	class CodeAction {
		diagnostics?: unknown[];
		command?: { title: string; command: string; arguments?: unknown[] };
		constructor(
			public readonly title: string,
			public readonly kind?: string
		) {}
	}
	return {
		CodeAction,
		CodeActionKind: { QuickFix: "quickfix" },
		DiagnosticSeverity: { Error: 0, Warning: 1, Information: 2, Hint: 3 },
		workspace: {
			getConfiguration: () => ({
				get: <T>(key: string, defaultValue?: T): T => (configValues.has(key) ? (configValues.get(key) as T) : (defaultValue as T)),
			}),
			openTextDocument: async () => ({
				languageId: "typescript",
				lineCount: 3,
				lineAt: (i: number) => ({ text: ["const a = 1;", "const b: string = a;", "console.log(b);"][i] ?? "" }),
			}),
			asRelativePath: () => "src/demo.ts",
		},
	};
});

import type * as vscode from "vscode";
import { DiagnosticCodeActionProvider, runDiagnosticAction, toDiagnosticInfo } from "../src/core/diagnostics";
import type { Job } from "../src/core/types";
import { buildDiagnosticExplainPrompt, buildDiagnosticFixPrompt } from "../src/utils/diagnostics";

describe("diagnostics", () => {
	beforeEach(() => {
		configValues.clear();
		configValues.set("enabled", true);
	});

	it("buildDiagnosticExplainPrompt e buildDiagnosticFixPrompt incluem metadados e trecho", () => {
		const info = { severity: "error" as const, line: 2, message: "Type 'number' is not assignable to type 'string'.", code: "2322", source: "ts" };
		const explain = buildDiagnosticExplainPrompt(info, "const b: string = a;", "typescript", "src/demo.ts");
		expect(explain).toContain("ERROR · ts · [2322]");
		expect(explain).toContain("src/demo.ts, linha 2");
		expect(explain).toContain("const b: string = a;");

		const fix = buildDiagnosticFixPrompt(info, "const b: string = a;", "typescript", "src/demo.ts");
		expect(fix).toContain("Corrija o problema");
		expect(fix).toContain("Type 'number' is not assignable");
	});

	it("DiagnosticCodeActionProvider retorna ações para erro/aviso e vazio para info/desabilitado", () => {
		const provider = new DiagnosticCodeActionProvider();
		const doc = { uri: { path: "/src/demo.ts" } } as unknown as vscode.TextDocument;
		const range = { start: { line: 1, character: 0 }, end: { line: 1, character: 5 } } as vscode.Range;

		const errorDiag = { severity: 0, range, message: "boom", code: { value: "TS2322" }, source: "ts" } as unknown as vscode.Diagnostic;
		expect(toDiagnosticInfo(errorDiag)).toEqual({ severity: "error", line: 2, message: "boom", code: "TS2322", source: "ts" });
		expect(toDiagnosticInfo({ severity: 2, range, message: "info" } as unknown as vscode.Diagnostic)).toEqual({
			severity: "info",
			line: 2,
			message: "info",
			code: undefined,
			source: undefined,
		});
		expect(toDiagnosticInfo({ severity: 3, range, message: "hint", code: 404 } as unknown as vscode.Diagnostic)).toEqual({
			severity: "hint",
			line: 2,
			message: "hint",
			code: "404",
			source: undefined,
		});

		const actions = provider.provideCodeActions(doc, range, { diagnostics: [errorDiag] } as vscode.CodeActionContext);
		expect(actions.map((a) => a.title)).toEqual(["CodeLens AI: Corrigir erro", "CodeLens AI: Explicar erro"]);
		expect(actions[0].command?.command).toBe("codelensAi.diagnostic.fix");
		expect(actions[1].command?.command).toBe("codelensAi.diagnostic.explain");

		const infoDiag = { severity: 2, range, message: "hint" } as unknown as vscode.Diagnostic;
		expect(provider.provideCodeActions(doc, range, { diagnostics: [infoDiag] } as vscode.CodeActionContext)).toEqual([]);

		configValues.set("enabled", false);
		expect(provider.provideCodeActions(doc, range, { diagnostics: [errorDiag] } as vscode.CodeActionContext)).toEqual([]);
	});

	it("runDiagnosticAction monta job e delega ao dispatch para fix e explain", async () => {
		const dispatched: Job[] = [];
		const uri = { path: "/src/demo.ts" } as vscode.Uri;
		const diag = {
			severity: 1,
			range: { start: { line: 1, character: 0 }, end: { line: 1, character: 10 } },
			message: "unused var",
			code: "noUnused",
			source: "biome",
		} as unknown as vscode.Diagnostic;

		await runDiagnosticAction("fix", uri, diag, async (job) => {
			dispatched.push(job);
		});
		await runDiagnosticAction("explain", uri, diag, async (job) => {
			dispatched.push(job);
		});

		expect(dispatched).toHaveLength(2);
		expect(dispatched[0].action.type).toBe("replace");
		expect(dispatched[0].action.prompt).toContain("unused var");
		expect(dispatched[1].action.type).toBe("chat");
		expect(dispatched[1].name).toBe("src/demo.ts:2");
	});
});
