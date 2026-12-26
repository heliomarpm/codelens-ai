import { describe, expect, it, vi } from "vitest";

vi.mock("vscode", () => {
	class LanguageModelError extends Error {
		constructor(
			message: string,
			public readonly code: string
		) {
			super(message);
		}
	}
	return {
		LanguageModelError,
		lm: undefined,
		StatusBarAlignment: { Left: 1, Right: 2 },
		window: {
			createOutputChannel: (name: string) => ({
				name,
				lines: [] as string[],
				appendLine(m: string) {
					this.lines.push(m);
				},
				show: () => {},
			}),
			createStatusBarItem: () => ({ text: "", tooltip: "", command: "", show: () => {}, hide: () => {} }),
		},
	};
});

import * as vscode from "vscode";
import { describe as describeErr, getRuntime, initRuntime, lmAvailable, log } from "../src/core/runtime";

describe("core/runtime", () => {
	it("getRuntime lança antes de inicializar e funciona após initRuntime", () => {
		expect(() => getRuntime()).toThrow("ainda não foi inicializado");
		const subscriptions: unknown[] = [];
		const rt = initRuntime({
			globalState: {},
			secrets: {},
			subscriptions,
		} as unknown as vscode.ExtensionContext);
		expect(subscriptions).toHaveLength(3);
		expect(getRuntime()).toBe(rt);

		log("mensagem de teste");
		expect((rt.out as unknown as { lines: string[] }).lines[0]).toContain("mensagem de teste");
	});

	it("describe formata LanguageModelError, Error e valores primitivos", () => {
		const lmErr = new (vscode.LanguageModelError as unknown as new (m: string, c: string) => Error)("sem saldo", "Quota");
		expect(describeErr(lmErr)).toBe("[Quota] sem saldo");
		expect(describeErr(new Error("boom"))).toBe("boom");
		expect(describeErr("texto")).toBe("texto");
	});

	it("lmAvailable retorna false quando vscode.lm não existe", () => {
		expect(lmAvailable()).toBe(false);
	});
});
