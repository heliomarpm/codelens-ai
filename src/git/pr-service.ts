import * as vscode from "vscode";
import type { CommitLanguage } from "../commands/commit";
import { buildPrPrompt } from "../commands/pr";
import { cfg, effectiveChoice, PROVIDER_LABEL } from "../core/config";
import { log } from "../core/runtime";
import { readyOrChoose } from "../execution/providers-ui";
import * as providers from "../utils/providers";
import { acquireRepository, gitExec } from "./client";
import { completeText, reportCommitError, runCommitTask } from "./commit-service";

async function resolveBaseRef(gitPath: string, cwd: string): Promise<string | undefined> {
	const refsOut = await gitExec(gitPath, cwd, ["for-each-ref", "--format=%(refname:short)", "refs/heads", "refs/remotes/origin", "refs/tags"]).catch(() => "");
	const refs = refsOut
		.split(/\r?\n/)
		.map((r) => r.trim())
		.filter((r) => r && r !== "origin/HEAD");

	const preferred = ["main", "master", "develop", "origin/main", "origin/master", "origin/develop"].filter((r) => refs.includes(r));
	const others = refs.filter((r) => !preferred.includes(r)).slice(0, 30);
	const MANUAL = "$(edit) Digitar outra branch ou tag…";
	const items = [...preferred, ...others, MANUAL];

	const picked = await vscode.window.showQuickPick(items, {
		placeHolder: "Selecione a branch ou tag base para comparar até HEAD",
	});
	if (!picked) return undefined;
	if (picked !== MANUAL) return picked;

	const manual = (
		await vscode.window.showInputBox({
			prompt: "Branch ou tag base (ex.: main, origin/main, v1.0.0)",
			placeHolder: "main",
			ignoreFocusOut: true,
		})
	)?.trim();
	return manual || undefined;
}

export async function generatePrDescription(arg?: unknown): Promise<void> {
	const acquired = await acquireRepository(arg);
	if (!acquired) return;
	const { git, repo } = acquired;
	const gitPath = git.git?.path || "git";
	const cwd = repo.rootUri.fsPath;

	const baseRef = await resolveBaseRef(gitPath, cwd);
	if (!baseRef) return;

	const override = { provider: cfg().get<string>("commit.provider", ""), model: cfg().get<string>("commit.model", "") };
	if (!(await readyOrChoose(effectiveChoice(override.provider)))) return;

	const providerName = PROVIDER_LABEL[effectiveChoice(override.provider)];
	let content: string | undefined;
	let usedLabel = providerName;

	try {
		const res = await runCommitTask("CodeLens AI · Gerando descrição de PR", true, async (progress, token) => {
			progress.report({ message: `Lendo commits desde ${baseRef}…` });
			const prepStart = Date.now();
			const [logOut, diffStat] = await Promise.all([
				gitExec(gitPath, cwd, ["log", `${baseRef}..HEAD`, "--no-merges", "--pretty=format:%s"]),
				gitExec(gitPath, cwd, ["diff", "--stat", `${baseRef}..HEAD`]).catch(() => ""),
			]);
			const commits = logOut
				.split(/\r?\n/)
				.map((line) => line.trim())
				.filter(Boolean);
			if (!commits.length && !diffStat.trim()) {
				vscode.window.showInformationMessage(`CodeLens AI: não há commits nem diferenças entre ${baseRef} e HEAD.`);
				return undefined;
			}
			const prompt = buildPrPrompt({
				baseRef,
				headRef: repo.state.HEAD?.name,
				commits,
				diffStat,
				language: cfg().get<CommitLanguage>("commit.language", "pt-BR"),
			});
			log(`pr: ${baseRef}..HEAD · ${commits.length} commits · preparo ${Date.now() - prepStart} ms · ${providerName}`);
			progress.report({ message: `(${providerName})…` });
			const startedAt = Date.now();
			const out = await completeText(prompt, "CodeLens AI · descrição de PR", override, token);
			if (!out) return undefined;
			log(`pr: concluído em ${Date.now() - startedAt} ms (${out.label})`);
			return out;
		});
		if (!res) return;
		content = res.text.trim();
		usedLabel = res.label;
	} catch (err) {
		if (err instanceof providers.ProviderError && err.code === "cancelled") return;
		await reportCommitError(err, effectiveChoice(override.provider), () => generatePrDescription(arg));
		return;
	}

	if (!content) {
		vscode.window.showWarningMessage("CodeLens AI: o modelo devolveu uma descrição vazia.");
		return;
	}

	const doc = await vscode.workspace.openTextDocument({ language: "markdown", content: `${content}\n` });
	await vscode.window.showTextDocument(doc, { preview: false });
	vscode.window.setStatusBarMessage(`CodeLens AI: descrição de PR gerada (${usedLabel}).`, 5000);
}
