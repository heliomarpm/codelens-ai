import { execFile } from "node:child_process";
import * as vscode from "vscode";

export interface GitChange {
	uri: vscode.Uri;
	originalUri?: vscode.Uri;
	/** Enum Status da API do Git (1 = novo no índice, 2/6 = removido, 3 = renomeado, 7 = não rastreado…). */
	status?: number;
}

export interface GitRepository {
	rootUri: vscode.Uri;
	inputBox: { value: string };
	state: {
		indexChanges: GitChange[];
		workingTreeChanges: GitChange[];
		untrackedChanges?: GitChange[];
		mergeChanges?: GitChange[];
		rebaseCommit?: unknown;
		HEAD?: { name?: string };
	};
	status?(): Promise<void>;
	diff(cached?: boolean): Promise<string>;
	log(options?: { maxEntries?: number }): Promise<{ message: string }[]>;
}

export interface GitApi {
	git?: { path: string };
	repositories: GitRepository[];
	getRepository(uri: vscode.Uri): GitRepository | null;
}

export interface ChangedFile {
	path: string;
	status: string;
	untracked: boolean;
	uri: vscode.Uri;
	/** Caminhos a preparar (inclui o nome antigo em renomeações). */
	paths: string[];
}

export async function getGitApi(): Promise<GitApi | undefined> {
	const ext = vscode.extensions.getExtension<{ getAPI(version: 1): GitApi }>("vscode.git");
	if (!ext) return undefined;
	try {
		const exports = ext.isActive ? ext.exports : await ext.activate();
		return exports.getAPI(1);
	} catch {
		return undefined; // extensão Git desativada
	}
}

/** Descobre o repositório: argumento do botão do SCM, editor ativo, único repositório ou uma lista para escolher. */
export async function resolveRepository(git: GitApi, arg: unknown): Promise<GitRepository | undefined> {
	const a = arg as { rootUri?: vscode.Uri; resourceStates?: { resourceUri?: vscode.Uri }[] } | undefined;
	// Campo de mensagem: Uri/rootUri. Título do SCM: SourceControl (rootUri). Grupo Changes/Staged: resourceStates.
	const root = arg instanceof vscode.Uri ? arg : (a?.rootUri ?? a?.resourceStates?.[0]?.resourceUri);
	if (root) {
		const r = git.getRepository(root) ?? git.repositories.find((x) => x.rootUri.fsPath === root.fsPath);
		if (r) return r;
	}
	const active = vscode.window.activeTextEditor?.document.uri;
	if (active) {
		const r = git.getRepository(active);
		if (r) return r;
	}
	if (git.repositories.length === 1) return git.repositories[0];
	const pick = await vscode.window.showQuickPick(
		git.repositories.map((r) => ({ label: vscode.workspace.asRelativePath(r.rootUri, true), repo: r })),
		{ placeHolder: "Repositório para gerar a mensagem de commit" }
	);
	return pick?.repo;
}

/** Resolve API do Git e repositório ativo, exibindo aviso quando indisponíveis. */
export async function acquireRepository(arg: unknown): Promise<{ git: GitApi; repo: GitRepository } | undefined> {
	const git = await getGitApi();
	if (!git || !git.repositories.length) {
		vscode.window.showWarningMessage("CodeLens AI: não encontrei um repositório Git aberto (a extensão Git do VS Code precisa estar ativa).");
		return undefined;
	}
	const repo = await resolveRepository(git, arg);
	if (!repo) return undefined;
	return { git, repo };
}

const relPath = (repo: GitRepository, uri: vscode.Uri) =>
	uri.fsPath
		.slice(repo.rootUri.fsPath.length)
		.replace(/^[\\/]+/, "")
		.replace(/\\/g, "/");

export function collectChanges(repo: GitRepository): ChangedFile[] {
	const map = new Map<string, ChangedFile>();
	const add = (c: GitChange, fromUntrackedGroup: boolean) => {
		const path = relPath(repo, c.uri);
		if (!path || map.has(path)) return;
		const st = c.status;
		const untracked = fromUntrackedGroup || st === 7;
		const renamed = st === 3 || st === 10;
		const status = untracked || st === 1 || st === 9 ? "novo" : st === 2 || st === 6 ? "removido" : renamed ? "renomeado" : "modificado";
		const paths = [path];
		if (renamed && c.originalUri) paths.push(relPath(repo, c.originalUri));
		map.set(path, { path, status, untracked, uri: c.uri, paths });
	};
	for (const c of repo.state.indexChanges) add(c, false);
	for (const c of repo.state.workingTreeChanges) add(c, false);
	for (const c of repo.state.untrackedChanges ?? []) add(c, true);
	return [...map.values()];
}

/** Executa o git sem shell (sem injeção) e sem nunca pular os hooks. */
export function gitExec(gitPath: string, cwd: string, args: string[]): Promise<string> {
	return new Promise((resolve, reject) => {
		execFile(gitPath, args, { cwd, maxBuffer: 20 * 1024 * 1024, env: { ...process.env, GIT_TERMINAL_PROMPT: "0" } }, (err, stdout, stderr) =>
			err ? reject(new Error((String(stderr) || String(stdout) || err.message).trim())) : resolve(String(stdout))
		);
	});
}
