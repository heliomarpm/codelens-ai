import { beforeEach, describe, expect, it, vi } from "vitest";

const configValues = new Map<string, unknown>();
const explLines: string[] = [];
let explShown = false;
let previewThrows = false;
let executedCmd: string | undefined;
let openedSide = false;
let infoChoice: string | undefined;

vi.mock("vscode", () => {
	class EventEmitter<T> {
		event = (_listener: (e: T) => void) => ({ dispose: () => {} });
		fire(_data?: T) {}
	}
	return {
		EventEmitter,
		StatusBarAlignment: { Left: 1, Right: 2 },
		ViewColumn: { Beside: 2 },
		Uri: {
			from: (parts: { scheme: string; path: string }) => ({ ...parts, toString: () => `${parts.scheme}:${parts.path}` }),
		},
		workspace: {
			getConfiguration: () => ({
				get: <T>(key: string, defaultValue?: T): T => (configValues.has(key) ? (configValues.get(key) as T) : (defaultValue as T)),
			}),
			openTextDocument: async () => ({}),
		},
		commands: {
			executeCommand: async (cmd: string) => {
				if (previewThrows) throw new Error("no preview");
				executedCmd = cmd;
			},
		},
		window: {
			createOutputChannel: () => ({
				appendLine: (m: string) => explLines.push(m),
				show: () => {
					explShown = true;
				},
			}),
			createStatusBarItem: () => ({ text: "", tooltip: "", command: "", show: () => {}, hide: () => {} }),
			showTextDocument: async () => {
				openedSide = true;
			},
			showInformationMessage: async () => infoChoice,
		},
	};
});

import type * as vscode from "vscode";
import { initRuntime } from "../src/core/runtime";
import { EXPL_URI, ExplanationProvider, openExplanation, showExplanation } from "../src/execution/explanation";

const job = {
	uri: { path: "/a.ts" } as vscode.Uri,
	sigLine: 0,
	endLine: 1,
	name: "fn",
	action: { id: "explain", title: "Explicar", prompt: "" },
	at: 1,
};

describe("execution/explanation", () => {
	beforeEach(() => {
		configValues.clear();
		explLines.length = 0;
		explShown = false;
		previewThrows = false;
		executedCmd = undefined;
		openedSide = false;
		infoChoice = undefined;
		initRuntime({ globalState: {}, secrets: {}, subscriptions: [] } as unknown as vscode.ExtensionContext);
	});

	it("showExplanation ignora off sem force e grava no Output com force ou output", async () => {
		configValues.set("explanationTarget", "off");
		showExplanation(job, "OpenAI", "texto");
		expect(explLines).toHaveLength(0);

		showExplanation(job, "OpenAI", "forçado", true);
		expect(explLines.some((l) => l.includes("forçado"))).toBe(true);
		expect(explShown).toBe(true);
	});

	it("showExplanation grava markdown e abre preview ou fallback", async () => {
		configValues.set("explanationTarget", "markdown");
		configValues.set("explanationAutoOpen", false);
		infoChoice = "Ver explicação";
		showExplanation(job, "Anthropic", "detalhe markdown");

		const provider = new ExplanationProvider();
		expect(provider.provideTextDocumentContent()).toContain("# Explicar · fn · Anthropic");
		expect(provider.provideTextDocumentContent()).toContain("detalhe markdown");

		await openExplanation();
		expect(executedCmd).toBe("markdown.showPreviewToSide");

		previewThrows = true;
		await openExplanation();
		expect(openedSide).toBe(true);
		expect(EXPL_URI.scheme).toBe("codelens-ai-expl");
	});
});
