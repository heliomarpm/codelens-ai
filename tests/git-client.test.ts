import { beforeEach, describe, expect, it, vi } from "vitest";

const warningMessages: string[] = [];
let gitExt: unknown;
let activeEditorUri: unknown;
let quickPickResult: unknown;

vi.mock("vscode", () => ({
	Uri: class {
		constructor(public readonly fsPath: string) {}
	},
	extensions: {
		getExtension: () => gitExt,
	},
	workspace: {
		asRelativePath: (uri: { fsPath: string }) => uri.fsPath,
	},
	window: {
		get activeTextEditor() {
			return activeEditorUri ? { document: { uri: activeEditorUri } } : undefined;
		},
		showQuickPick: async () => quickPickResult,
		showWarningMessage: async (msg: string) => {
			warningMessages.push(msg);
			return undefined;
		},
	},
}));

import * as vscode from "vscode";
import { acquireRepository, collectChanges, getGitApi, gitExec, resolveRepository } from "../src/git/client";

function makeRepo(root: string, overrides: Record<string, unknown> = {}) {
	return {
		rootUri: new vscode.Uri(root),
		inputBox: { value: "" },
		state: {
			indexChanges: [],
			workingTreeChanges: [],
			untrackedChanges: [],
		},
		diff: async () => "",
		log: async () => [],
		...overrides,
	};
}

describe("git/client", () => {
	beforeEach(() => {
		warningMessages.length = 0;
		gitExt = undefined;
		activeEditorUri = undefined;
		quickPickResult = undefined;
	});

	it("getGitApi lida com extensão ausente, ativa, inativa e erro", async () => {
		expect(await getGitApi()).toBeUndefined();

		const api = { repositories: [], getRepository: () => null };
		gitExt = { isActive: true, exports: { getAPI: () => api } };
		expect(await getGitApi()).toBe(api);

		gitExt = { isActive: false, activate: async () => ({ getAPI: () => api }) };
		expect(await getGitApi()).toBe(api);

		gitExt = {
			isActive: false,
			activate: async () => {
				throw new Error("disabled");
			},
		};
		expect(await getGitApi()).toBeUndefined();
	});

	it("resolveRepository prioriza arg, editor ativo, único repo e QuickPick", async () => {
		const repoA = makeRepo("/repoA");
		const repoB = makeRepo("/repoB");
		const git = {
			repositories: [repoA, repoB],
			getRepository: (uri: { fsPath: string }) => (uri.fsPath.startsWith("/repoA") ? repoA : uri.fsPath.startsWith("/repoB") ? repoB : null),
		};

		expect(await resolveRepository(git, new vscode.Uri("/repoA/src/a.ts"))).toBe(repoA);
		expect(await resolveRepository(git, { rootUri: new vscode.Uri("/repoB") })).toBe(repoB);
		expect(await resolveRepository(git, { resourceStates: [{ resourceUri: new vscode.Uri("/repoA/f.ts") }] })).toBe(repoA);

		activeEditorUri = new vscode.Uri("/repoB/index.ts");
		expect(await resolveRepository(git, undefined)).toBe(repoB);

		activeEditorUri = undefined;
		quickPickResult = { repo: repoA };
		expect(await resolveRepository(git, undefined)).toBe(repoA);

		const single = { repositories: [repoA], getRepository: () => null };
		expect(await resolveRepository(single, undefined)).toBe(repoA);

		// fallback por fsPath quando getRepository retorna null
		const byPath = { repositories: [repoA, repoB], getRepository: () => null };
		expect(await resolveRepository(byPath, new vscode.Uri("/repoB"))).toBe(repoB);
	});

	it("acquireRepository exibe aviso quando Git está indisponível ou nenhum repo é escolhido", async () => {
		expect(await acquireRepository(undefined)).toBeUndefined();
		expect(warningMessages).toHaveLength(1);

		const repoA = makeRepo("/repoA");
		const repoB = makeRepo("/repoB");
		gitExt = { isActive: true, exports: { getAPI: () => ({ repositories: [repoA, repoB], getRepository: () => null }) } };
		quickPickResult = undefined;
		expect(await acquireRepository(undefined)).toBeUndefined();

		gitExt = { isActive: true, exports: { getAPI: () => ({ repositories: [repoA], getRepository: () => repoA }) } };
		const acquired = await acquireRepository(undefined);
		expect(acquired?.repo).toBe(repoA);
	});

	it("collectChanges deduplica e classifica novo, modificado, removido e renomeado", () => {
		const repo = makeRepo("/repo", {
			state: {
				indexChanges: [
					{ uri: new vscode.Uri("/repo/a.ts"), status: 1 },
					{ uri: new vscode.Uri("/repo/b.ts"), originalUri: new vscode.Uri("/repo/old-b.ts"), status: 3 },
					{ uri: new vscode.Uri("/repo/a.ts"), status: 5 },
				],
				workingTreeChanges: [{ uri: new vscode.Uri("/repo/c.ts"), status: 2 }],
				untrackedChanges: [{ uri: new vscode.Uri("/repo/d.ts"), status: 7 }],
			},
		});
		const changes = collectChanges(repo);
		expect(changes.map((c) => `${c.path}:${c.status}`)).toEqual(["a.ts:novo", "b.ts:renomeado", "c.ts:removido", "d.ts:novo"]);
		expect(changes[1].paths).toEqual(["b.ts", "old-b.ts"]);
	});

	it("gitExec executa comando real e rejeita em erro", async () => {
		const out = await gitExec("git", process.cwd(), ["--version"]);
		expect(out.toLowerCase()).toContain("git version");
		await expect(gitExec("git", process.cwd(), ["comando-inexistente-xyz"])).rejects.toThrow();
	});
});
