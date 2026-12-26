import { beforeEach, describe, expect, it, vi } from "vitest";

const warningMessages: string[] = [];
const executedCommands: string[] = [];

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
			public readonly command?: { title: string; command: string; arguments?: unknown[] }
		) {}
	}
	return {
		EventEmitter,
		Position,
		Range,
		CodeLens,
		ProgressLocation: { Notification: 15 },
		Uri: {
			from: (parts: { scheme: string; path: string }) => ({ ...parts, toString: () => `${parts.scheme}:${parts.path}` }),
		},
		workspace: {
			getConfiguration: () => ({
				get: <T>(_key: string, defaultValue?: T): T => defaultValue as T,
			}),
			openTextDocument: async () => ({}),
		},
		window: {
			showTextDocument: async () => {},
			showWarningMessage: async (msg: string) => {
				warningMessages.push(msg);
				return undefined;
			},
			showErrorMessage: async () => undefined,
			showInformationMessage: async () => undefined,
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
import { applyPlan, discardPlan, PlanLensProvider } from "../src/git/commit-plan";

describe("git/commit-plan", () => {
	beforeEach(() => {
		warningMessages.length = 0;
		executedCommands.length = 0;
	});

	it("PlanLensProvider retorna vazio para documentos sem PLAN_MARK ou sem plano ativo", () => {
		const provider = new PlanLensProvider();
		const plainDoc = {
			uri: { toString: () => "untitled:Untitled-1" },
			getText: () => "# Documento comum",
		} as unknown as vscode.TextDocument;
		expect(provider.provideCodeLenses(plainDoc)).toEqual([]);

		const unmarkedPlan = {
			uri: { toString: () => "untitled:Untitled-2" },
			getText: () => `${PLAN_MARK}\n=== COMMIT 1 ===\n[arquivos]\na.ts\n[mensagem]\nfeat: a`,
		} as unknown as vscode.TextDocument;
		expect(provider.provideCodeLenses(unmarkedPlan)).toEqual([]);
	});

	it("applyPlan avisa quando o plano não está mais ativo", async () => {
		await applyPlan({ toString: () => "untitled:expirado" } as unknown as vscode.Uri);
		expect(warningMessages).toHaveLength(1);
		expect(warningMessages[0]).toContain("não está mais ativo");
	});

	it("discardPlan executa revertAndCloseActiveEditor", async () => {
		await discardPlan({ toString: () => "untitled:descarte" } as unknown as vscode.Uri);
		expect(executedCommands).toContain("workbench.action.revertAndCloseActiveEditor");
	});
});
