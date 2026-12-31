import { execFile } from "node:child_process";
import * as vscode from "vscode";
import { getRuntime, log } from "../core/runtime";
import { buildTestCommand, buildTestFixPrompt } from "../utils/test-file";

export const MAX_TEST_FIX_ATTEMPTS = 2;

export interface TestRunResult {
	ok: boolean;
	output: string;
	command: string;
}

/** Executa um único arquivo de teste sem shell (prevenção de injeção) com timeout de 60 s. */
export function runGeneratedTest(cwd: string, frameworkName: string, relTestPath: string): Promise<TestRunResult | undefined> {
	const spec = buildTestCommand(frameworkName, relTestPath, process.platform === "win32");
	if (!spec) return Promise.resolve(undefined);
	const command = `${spec.cmd} ${spec.args.join(" ")}`;
	return new Promise((resolve) => {
		execFile(
			spec.cmd,
			spec.args,
			{ cwd, timeout: 60_000, maxBuffer: 5 * 1024 * 1024, env: { ...process.env, CI: "1", NO_COLOR: "1" } },
			(err, stdout, stderr) => {
				const combined = [String(stdout ?? ""), String(stderr ?? "")].filter((s) => s.trim()).join("\n").slice(-4000);
				if (!err) {
					resolve({ ok: true, output: combined, command });
					return;
				}
				resolve({ ok: false, output: combined || err.message, command });
			}
		);
	});
}

export interface ValidateAndRepairOptions {
	folder: vscode.WorkspaceFolder;
	frameworkName: string;
	relTestPath: string;
	languageId: string;
	initialCode: string;
	generateFix: (prompt: string, attempt: number) => Promise<string | undefined>;
	applyCode: (code: string) => Promise<void>;
	runner?: typeof runGeneratedTest;
}

/**
 * Roda o arquivo de teste gerado e, se falhar, pede correção à IA em até `MAX_TEST_FIX_ATTEMPTS` tentativas.
 * Só deve ser chamada em workspaces confiáveis.
 */
export async function validateAndRepairTest(opts: ValidateAndRepairOptions): Promise<{ passed: boolean; attempts: number; lastOutput?: string }> {
	if (!vscode.workspace.isTrusted) return { passed: true, attempts: 0 };
	const runner = opts.runner ?? runGeneratedTest;
	let currentCode = opts.initialCode;
	let lastOutput = "";

	for (let attempt = 0; attempt <= MAX_TEST_FIX_ATTEMPTS; attempt++) {
		const res = await runner(opts.folder.uri.fsPath, opts.frameworkName, opts.relTestPath);
		if (!res) return { passed: true, attempts: attempt };

		if (res.ok) {
			log(`test-runner: ${opts.relTestPath} passou (tentativa ${attempt + 1}) via ${res.command}`);
			vscode.window.setStatusBarMessage(
				`CodeLens IA: testes em ${opts.relTestPath} passaram${attempt > 0 ? ` após ${attempt} correção(ões)` : ""}.`,
				6000
			);
			return { passed: true, attempts: attempt };
		}

		lastOutput = res.output;
		log(`test-runner: ${opts.relTestPath} falhou (tentativa ${attempt + 1}/${MAX_TEST_FIX_ATTEMPTS + 1}): ${res.output.slice(0, 400)}`);
		if (attempt === MAX_TEST_FIX_ATTEMPTS) break;

		const fixPrompt = buildTestFixPrompt(opts.relTestPath, opts.languageId, currentCode, res.output);
		const fixed = await opts.generateFix(fixPrompt, attempt + 1);
		if (!fixed?.trim()) break;
		currentCode = fixed;
		await opts.applyCode(fixed);
	}

	const choice = await vscode.window.showWarningMessage(
		`CodeLens IA: os testes em ${opts.relTestPath} continuam falhando após ${MAX_TEST_FIX_ATTEMPTS} tentativa(s) de correção.`,
		"Ver log"
	);
	if (choice === "Ver log") getRuntime().out.show();
	return { passed: false, attempts: MAX_TEST_FIX_ATTEMPTS, lastOutput };
}
