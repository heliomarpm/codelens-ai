import { beforeEach, describe, expect, it, vi } from "vitest";

const warningMessages: string[] = [];
const statusMessages: string[] = [];
let workspaceTrusted = true;
let outputShown = false;
let execFileBehavior: (cmd: string, args: string[], opts: unknown, cb: (err: Error | null, stdout: string, stderr: string) => void) => void = (
	_cmd,
	_args,
	_opts,
	cb
) => cb(null, "ok", "");

vi.mock("node:child_process", () => ({
	execFile: (cmd: string, args: string[], opts: unknown, cb: (err: Error | null, stdout: string, stderr: string) => void) =>
		execFileBehavior(cmd, args, opts, cb),
}));

vi.mock("vscode", () => ({
	StatusBarAlignment: { Left: 1, Right: 2 },
	workspace: {
		get isTrusted() {
			return workspaceTrusted;
		},
	},
	window: {
		createOutputChannel: () => ({
			appendLine: () => {},
			show: () => {
				outputShown = true;
			},
		}),
		createStatusBarItem: () => ({ text: "", tooltip: "", command: "", show: () => {}, hide: () => {} }),
		setStatusBarMessage: (msg: string) => {
			statusMessages.push(msg);
		},
		showWarningMessage: async (msg: string) => {
			warningMessages.push(msg);
			return "Ver log";
		},
	},
}));

import type * as vscode from "vscode";
import { initRuntime } from "../src/core/runtime";
import { MAX_TEST_FIX_ATTEMPTS, runGeneratedTest, validateAndRepairTest } from "../src/execution/test-runner";
import { buildTestCommand, buildTestFixPrompt } from "../src/utils/test-file";

const folder = { uri: { fsPath: "/ws" } } as unknown as vscode.WorkspaceFolder;

describe("execution/test-runner", () => {
	beforeEach(() => {
		warningMessages.length = 0;
		statusMessages.length = 0;
		workspaceTrusted = true;
		outputShown = false;
		initRuntime({ globalState: {}, secrets: {}, subscriptions: [] } as unknown as vscode.ExtensionContext);
	});

	it("buildTestCommand e buildTestFixPrompt montam comandos e prompt seguros", () => {
		expect(buildTestCommand("Vitest", "tests/a.test.ts", false)).toEqual({ cmd: "npx", args: ["vitest", "run", "tests/a.test.ts"] });
		expect(buildTestCommand("Vitest", "tests/a.test.ts", true)).toEqual({ cmd: "npx.cmd", args: ["vitest", "run", "tests/a.test.ts"] });
		expect(buildTestCommand("go test", "pkg/server/handler_test.go")).toEqual({ cmd: "go", args: ["test", "./pkg/server"] });
		expect(buildTestCommand("Desconhecido", "tests/a.test.ts")).toBeUndefined();

		const prompt = buildTestFixPrompt("tests/a.test.ts", "typescript", "it('x', () => {})", "ReferenceError: x is not defined");
		expect(prompt).toContain("ReferenceError: x is not defined");
		expect(prompt).toContain("tests/a.test.ts");
	});

	it("não executa nada em workspace não confiável", async () => {
		workspaceTrusted = false;
		const runner = vi.fn();
		const res = await validateAndRepairTest({
			folder,
			frameworkName: "Vitest",
			relTestPath: "tests/a.test.ts",
			languageId: "typescript",
			initialCode: "code",
			generateFix: async () => undefined,
			applyCode: async () => {},
			runner,
		});
		expect(res).toEqual({ passed: true, attempts: 0 });
		expect(runner).not.toHaveBeenCalled();
	});

	it("passa direto na primeira execução e corrige quando falha uma vez", async () => {
		const runnerPass = vi.fn(async () => ({ ok: true, output: "ok", command: "npx vitest run a.test.ts" }));
		const passRes = await validateAndRepairTest({
			folder,
			frameworkName: "Vitest",
			relTestPath: "tests/a.test.ts",
			languageId: "typescript",
			initialCode: "v1",
			generateFix: async () => "v2",
			applyCode: async () => {},
			runner: runnerPass,
		});
		expect(passRes).toEqual({ passed: true, attempts: 0 });
		expect(statusMessages[0]).toContain("passaram");

		const applied: string[] = [];
		let calls = 0;
		const runnerFlaky = vi.fn(async () => {
			calls++;
			return calls === 1
				? { ok: false, output: "AssertionError: boom", command: "npx vitest run a.test.ts" }
				: { ok: true, output: "ok", command: "npx vitest run a.test.ts" };
		});
		const fixRes = await validateAndRepairTest({
			folder,
			frameworkName: "Vitest",
			relTestPath: "tests/a.test.ts",
			languageId: "typescript",
			initialCode: "v1",
			generateFix: async () => "v2",
			applyCode: async (code) => {
				applied.push(code);
			},
			runner: runnerFlaky,
		});
		expect(fixRes).toEqual({ passed: true, attempts: 1 });
		expect(applied).toEqual(["v2"]);
	});

	it("aciona circuit breaker após MAX_TEST_FIX_ATTEMPTS falhas e oferece Ver log", async () => {
		const runnerFail = vi.fn(async () => ({ ok: false, output: "fail", command: "npx vitest run a.test.ts" }));
		const generateFix = vi.fn(async () => "fixed");
		const res = await validateAndRepairTest({
			folder,
			frameworkName: "Vitest",
			relTestPath: "tests/a.test.ts",
			languageId: "typescript",
			initialCode: "v1",
			generateFix,
			applyCode: async () => {},
			runner: runnerFail,
		});
		expect(res.passed).toBe(false);
		expect(res.attempts).toBe(MAX_TEST_FIX_ATTEMPTS);
		expect(generateFix).toHaveBeenCalledTimes(MAX_TEST_FIX_ATTEMPTS);
		expect(warningMessages).toHaveLength(1);
		expect(outputShown).toBe(true);
	});

	it("runGeneratedTest executa sem shell e trata sucesso, erro e framework desconhecido", async () => {
		expect(await runGeneratedTest("/ws", "Desconhecido", "tests/a.test.ts")).toBeUndefined();

		execFileBehavior = (_cmd, _args, _opts, cb) => cb(null, "2 passed", "");
		const okRes = await runGeneratedTest("/ws", "Vitest", "tests/a.test.ts");
		expect(okRes?.ok).toBe(true);
		expect(okRes?.output).toBe("2 passed");

		execFileBehavior = (_cmd, _args, _opts, cb) => cb(new Error("exit 1"), "fail out", "fail err");
		const failOut = await runGeneratedTest("/ws", "Vitest", "tests/a.test.ts");
		expect(failOut?.ok).toBe(false);
		expect(failOut?.output).toContain("fail out");
		expect(failOut?.output).toContain("fail err");

		execFileBehavior = (_cmd, _args, _opts, cb) => cb(new Error("ENOENT"), "", "");
		const failMsg = await runGeneratedTest("/ws", "Vitest", "tests/a.test.ts");
		expect(failMsg?.ok).toBe(false);
		expect(failMsg?.output).toBe("ENOENT");
	});
});
