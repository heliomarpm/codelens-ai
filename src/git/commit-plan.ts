import * as vscode from "vscode";
import * as commit from "../commands/commit";
import { cfg, effectiveChoice, PROVIDER_LABEL } from "../core/config";
import { describe, getRuntime, log } from "../core/runtime";
import { readyOrChoose } from "../execution/providers-ui";
import * as providers from "../utils/providers";
import { acquireRepository, type ChangedFile, collectChanges, gitExec, type GitRepository } from "./client";
import { completeWithRetry, loadCommitInstructions, reportCommitError, resolveEmoji, runCommitTask } from "./commit-service";

interface PlanContext {
	repo: GitRepository;
	changed: ChangedFile[];
	gitPath: string;
}

const plans = new Map<string, PlanContext>();
const BINARY_EXT = /\.(png|jpe?g|gif|webp|ico|pdf|zip|gz|7z|woff2?|ttf|eot|mp[34]|exe|dll|so|bin)$/i;

async function readNewFileSnippets(files: ChangedFile[]): Promise<{ path: string; snippet: string }[]> {
	const newFiles: { path: string; snippet: string }[] = [];
	let budget = 12000;
	for (const f of files.filter((item) => item.untracked && !BINARY_EXT.test(item.path)).slice(0, 30)) {
		if (budget <= 0) break;
		try {
			const text = new TextDecoder().decode((await vscode.workspace.fs.readFile(f.uri)).slice(0, 4000));
			if (text.includes("\u0000")) continue;
			const snippet = text.slice(0, Math.min(2000, budget));
			budget -= snippet.length;
			newFiles.push({ path: f.path, snippet });
		} catch {
			/* ignora arquivos ilegíveis */
		}
	}
	return newFiles;
}

export async function splitCommits(arg?: unknown): Promise<void> {
	const acquired = await acquireRepository(arg);
	if (!acquired) return;
	const { git, repo } = acquired;

	if ((repo.state.mergeChanges?.length ?? 0) > 0 || repo.state.rebaseCommit) {
		vscode.window.showWarningMessage("CodeLens AI: há um merge ou rebase em andamento. Conclua-o antes de dividir em commits.");
		return;
	}
	const all = collectChanges(repo);
	const secretPaths = all.filter((f) => commit.isSecretPath(f.path)).map((f) => f.path);
	const files = all.filter((f) => !commit.isSecretPath(f.path));
	if (!files.length) {
		vscode.window.showInformationMessage(
			secretPaths.length ? "CodeLens AI: só há arquivos que parecem segredos (.env, chaves…), que nunca são incluídos." : "CodeLens AI: não há alterações para commitar."
		);
		return;
	}
	if (files.length > 300) {
		vscode.window.showWarningMessage(`CodeLens AI: são ${files.length} arquivos alterados; divida em partes menores (prepare um subconjunto e gere a mensagem).`);
		return;
	}
	if (repo.state.indexChanges.length) {
		const c = await vscode.window.showWarningMessage(
			"Já existem arquivos preparados (staged). Para dividir em commits, a preparação será refeita grupo a grupo. Nenhuma alteração nos arquivos é perdida. Continuar?",
			{ modal: true },
			"Continuar"
		);
		if (c !== "Continuar") return;
	}

	const override = { provider: cfg().get<string>("commit.provider", ""), model: cfg().get<string>("commit.model", "") };
	if (!(await readyOrChoose(effectiveChoice(override.provider)))) return;

	const maxAttempts = Math.min(5, Math.max(1, cfg().get<number>("commit.maxAttempts", 3)));
	const providerName = PROVIDER_LABEL[effectiveChoice(override.provider)];
	const changedPaths = files.map((f) => f.path);

	let built: { content: string; commits: number } | undefined;
	try {
		built = await runCommitTask("CodeLens AI · dividindo em commits", true, async (progress, token) => {
			progress.report({ message: "Lendo as alterações…" });
			const prepStart = Date.now();
			const [stagedDiff, unstagedDiff, newFiles, recentLog, instructions] = await Promise.all([
				repo.diff(true),
				repo.diff(false),
				readNewFileSnippets(files),
				repo.log({ maxEntries: 10 }).catch(() => []),
				loadCommitInstructions(repo),
			]);
			const tracked = [stagedDiff, unstagedDiff].filter((d) => d.trim()).join("\n");
			const prepMs = Date.now() - prepStart;
			const recentAll = recentLog.map((c) => c.message.split("\n")[0]);
			const style = resolveEmoji(recentAll);
			const prompt = commit.buildPlanPrompt({
				files: files.map((f) => ({ path: f.path, status: f.status })),
				diff: commit.condenseDiff(tracked, cfg().get<number>("commit.maxDiffChars", 12000)),
				newFiles,
				branch: repo.state.HEAD?.name,
				recent: cfg().get<boolean>("commit.useRecentCommits", true) ? recentAll : [],
				language: cfg().get<commit.CommitLanguage>("commit.language", "pt-BR"),
				bodyMode: cfg().get<commit.BodyMode>("commit.body", "auto"),
				instructions,
				maxCommits: Math.min(20, Math.max(1, cfg().get<number>("commit.maxCommits", 8))),
			});
			log(`commit (vários): ${files.length} arquivos · diff ${tracked.length} caracteres · preparo ${prepMs} ms · ${providerName}`);

			const out = await completeWithRetry({
				prompt,
				title: "CodeLens AI · divisão em commits",
				override,
				parse: (t: string) => commit.parsePlanJson(t, changedPaths),
				maxAttempts,
				progress,
				token,
				providerName,
			});
			if (!out) return undefined;
			if (!out.value) throw new Error("o modelo não devolveu um plano de commits válido");
			const refs = commit.ticketFromBranch(repo.state.HEAD?.name);
			const plan = out.value;
			const content = commit.renderPlanDoc(
				plan.commits.map((c) => ({ files: c.files, message: commit.renderCommit(c.data, { ...style, refs }) })),
				{ leftover: plan.leftover, secrets: secretPaths, unknown: plan.unknown }
			);
			return { content, commits: plan.commits.length };
		});
	} catch (err) {
		if (err instanceof providers.ProviderError && err.code === "cancelled") return;
		await reportCommitError(err, effectiveChoice(override.provider), () => splitCommits(arg));
		return;
	}
	if (!built) return;

	const doc = await vscode.workspace.openTextDocument({ language: "markdown", content: built.content });
	plans.set(doc.uri.toString(), { repo, changed: files, gitPath: git.git?.path || "git" });
	await vscode.window.showTextDocument(doc, { preview: false });
	vscode.window.setStatusBarMessage(
		`CodeLens AI: ${built.commits} commit${built.commits === 1 ? "" : "s"} proposto${built.commits === 1 ? "" : "s"}. Revise e use "Criar commits" no topo do arquivo.`,
		8000
	);
}

/** CodeLens "Criar N commits | Descartar" no topo do documento de revisão. */
export class PlanLensProvider implements vscode.CodeLensProvider {
	provideCodeLenses(doc: vscode.TextDocument): vscode.CodeLens[] {
		if (!doc.getText().startsWith(commit.PLAN_MARK) || !plans.has(doc.uri.toString())) return [];
		const n = commit.parsePlanDoc(doc.getText()).commits.length;
		const at = new vscode.Range(0, 0, 0, 0);
		return [
			new vscode.CodeLens(at, {
				title: `$(check) Criar ${n} commit${n === 1 ? "" : "s"}`,
				command: "codelens-ai.commit.applyPlan",
				arguments: [doc.uri],
			}),
			new vscode.CodeLens(at, {
				title: "$(close) Descartar",
				command: "codelens-ai.commit.discardPlan",
				arguments: [doc.uri],
			}),
		];
	}
}

async function closePlanDocument(uri: vscode.Uri): Promise<void> {
	plans.delete(uri.toString());
	try {
		await vscode.window.showTextDocument(await vscode.workspace.openTextDocument(uri), { preview: false });
		await vscode.commands.executeCommand("workbench.action.revertAndCloseActiveEditor");
	} catch {
		/* o documento já foi fechado */
	}
}

export async function discardPlan(uri: vscode.Uri): Promise<void> {
	await closePlanDocument(uri);
}

export async function applyPlan(uri: vscode.Uri): Promise<void> {
	const ctx = plans.get(uri.toString());
	if (!ctx) {
		vscode.window.showWarningMessage("CodeLens AI: este plano não está mais ativo. Gere a divisão de novo.");
		return;
	}
	const doc = await vscode.workspace.openTextDocument(uri);
	const parsed = commit.parsePlanDoc(doc.getText());
	const errors = [
		...parsed.errors,
		...commit.validatePlanFiles(
			parsed.commits,
			ctx.changed.map((f) => f.path)
		),
	];
	if (!parsed.commits.length && !errors.length) errors.push("Não há nenhum commit no documento.");
	if (errors.length) {
		await vscode.window.showErrorMessage("CodeLens AI: corrija o plano antes de criar os commits.", {
			modal: true,
			detail: errors.slice(0, 5).join("\n"),
		});
		return;
	}

	const n = parsed.commits.length;
	const confirm = await vscode.window.showWarningMessage(
		`Criar ${n} commit${n === 1 ? "" : "s"}?`,
		{
			modal: true,
			detail:
				parsed.commits.map((c, i) => `${i + 1}. ${c.message.split("\n")[0]} (${c.files.length} arquivo${c.files.length === 1 ? "" : "s"})`).join("\n") +
				"\n\nA preparação (staging) será refeita grupo a grupo. Nada é enviado (push) e os hooks do Git continuam valendo.",
		},
		"Criar commits"
	);
	if (confirm !== "Criar commits") return;

	const byPath = new Map(ctx.changed.map((f) => [f.path, f]));
	const cwd = ctx.repo.rootUri.fsPath;
	const git = (args: string[]) => gitExec(ctx.gitPath, cwd, args);
	const created: string[] = [];
	let headBefore: string | undefined;
	let failure: unknown;

	await runCommitTask("CodeLens AI · criando commits", false, async (progress) => {
		try {
			headBefore = (await git(["rev-parse", "--verify", "-q", "HEAD"])).trim() || undefined;
		} catch {
			headBefore = undefined; // repositório sem commits
		}
		try {
			await git(["reset", "-q"]);
			for (let i = 0; i < n; i++) {
				const c = parsed.commits[i];
				const subject = c.message.split("\n")[0];
				progress.report({ message: `Commit ${i + 1} de ${n}: ${subject.slice(0, 60)}` });
				const paths = [...new Set(c.files.flatMap((f) => byPath.get(f)?.paths ?? [f]))];
				await git(["add", "-A", "--", ...paths]);
				await git(["commit", "-m", c.message]);
				created.push(subject);
				log(`commit ${i + 1}/${n} criado: ${subject}`);
			}
		} catch (err) {
			failure = err;
		}
	});

	await ctx.repo.status?.();
	if (failure) {
		log(`falha ao criar commits: ${describe(failure)}`);
		const c = await vscode.window.showErrorMessage(
			`CodeLens AI: o commit ${created.length + 1} de ${n} falhou (${created.length} já criado${created.length === 1 ? "" : "s"}). ${describe(failure)}`,
			{ modal: true, detail: "As alterações restantes continuam no seu projeto, e você pode corrigir e gerar a divisão de novo." },
			"Ver log"
		);
		if (c === "Ver log") getRuntime().out.show();
		return;
	}

	let lastHead: string | undefined;
	try {
		lastHead = (await git(["rev-parse", "HEAD"])).trim();
	} catch {
		lastHead = undefined;
	}
	await closePlanDocument(uri);
	const canUndo = !!headBefore && !!lastHead;
	void vscode.window
		.showInformationMessage(`CodeLens AI: ${n} commit${n === 1 ? "" : "s"} criado${n === 1 ? "" : "s"}. Nada foi enviado (push).`, ...(canUndo ? ["Desfazer"] : []))
		.then(async (c) => {
			if (c !== "Desfazer" || !headBefore) return;
			try {
				if ((await git(["rev-parse", "HEAD"])).trim() !== lastHead) {
					vscode.window.showWarningMessage("CodeLens AI: o histórico mudou depois da criação, então não desfiz nada.");
					return;
				}
				await git(["reset", "--soft", headBefore]);
				await ctx.repo.status?.();
				vscode.window.setStatusBarMessage("CodeLens AI: commits desfeitos (as alterações voltaram para a área de preparação).", 6000);
			} catch (err) {
				vscode.window.showErrorMessage(`CodeLens AI: não consegui desfazer. ${describe(err)}`);
			}
		});
}
