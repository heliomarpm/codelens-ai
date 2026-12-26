import * as assert from "node:assert/strict";
import { beforeEach, describe, it, vi } from "vitest";

const configValues = new Map<string, unknown>();
const inspectValues = new Map<string, { globalValue?: unknown; workspaceValue?: unknown; workspaceFolderValue?: unknown }>();
const commandsExecuted: Array<{ cmd: string; args: unknown[] }> = [];
const infoMessages: string[] = [];
let workspaceTrusted = true;
let fileContent: string | undefined;

vi.mock("vscode", () => {
	class EventEmitter<T> {
		event = (_listener: (e: T) => void) => ({ dispose: () => {} });
		fire(_data?: T) {}
	}
	class CancellationTokenSource {
		private listeners: Array<() => void> = [];
		public readonly token = {
			isCancellationRequested: false,
			onCancellationRequested: (cb: () => void) => {
				this.listeners.push(cb);
				return { dispose: () => {} };
			},
		};
		cancel() {
			this.token.isCancellationRequested = true;
			for (const cb of this.listeners) cb();
		}
		dispose() {}
	}
	return {
		EventEmitter,
		CancellationTokenSource,
		Uri: {
			from: (parts: { scheme: string; path: string }) => ({ ...parts, toString: () => `${parts.scheme}:${parts.path}` }),
			joinPath: (base: { fsPath: string }, ...parts: string[]) => ({
				fsPath: [base.fsPath, ...parts].join("/"),
			}),
		},
		workspace: {
			get isTrusted() {
				return workspaceTrusted;
			},
			getConfiguration: () => ({
				get: <T>(key: string, defaultValue?: T): T => (configValues.has(key) ? (configValues.get(key) as T) : (defaultValue as T)),
				inspect: (key: string) => inspectValues.get(key),
			}),
			fs: {
				readFile: async () => {
					if (fileContent === undefined) throw new Error("ENOENT");
					return new TextEncoder().encode(fileContent);
				},
			},
		},
		commands: {
			executeCommand: async (cmd: string, ...args: unknown[]) => {
				commandsExecuted.push({ cmd, args });
			},
		},
		window: {
			showInformationMessage: (msg: string) => {
				infoMessages.push(msg);
				return Promise.resolve(undefined);
			},
			setStatusBarMessage: () => {},
		},
		ProgressLocation: { Notification: 15 },
	};
});

import type { GitRepository } from "../src/git/client";
import { cancelCommit, loadCommitInstructions, resolveEmoji, withCommitBusy } from "../src/git/commit-service";

const repo = { rootUri: { fsPath: "/repo" } } as unknown as GitRepository;

describe("git/commit-service", () => {
	beforeEach(() => {
		configValues.clear();
		inspectValues.clear();
		commandsExecuted.length = 0;
		infoMessages.length = 0;
		workspaceTrusted = true;
		fileContent = undefined;
	});

	it("resolveEmoji respeita on, off, legado useEmoji e auto", () => {
		configValues.set("commit.emoji", "on");
		configValues.set("commit.emojiPosition", "beforeType");
		assert.deepEqual(resolveEmoji([]), { useEmoji: true, emojiPosition: "beforeType" });

		configValues.set("commit.emoji", "off");
		assert.deepEqual(resolveEmoji(["✨ feat: a", "🐛 fix: b", "🔧 chore: c"]), { useEmoji: false, emojiPosition: "beforeType" });

		configValues.clear();
		inspectValues.set("commit.useEmoji", { globalValue: false });
		configValues.set("commit.useEmoji", false);
		assert.deepEqual(resolveEmoji(["✨ feat: a", "🐛 fix: b", "🔧 chore: c"]), { useEmoji: false, emojiPosition: "afterColon" });

		configValues.clear();
		inspectValues.clear();
		assert.deepEqual(resolveEmoji(["✨ feat: a", "🐛 fix: b", "🔧 chore: c"]), { useEmoji: true, emojiPosition: "beforeType" });
	});

	it("loadCommitInstructions combina inline e arquivo apenas em workspaces confiáveis", async () => {
		configValues.set("commit.instructions", "Regra inline");
		configValues.set("commit.instructionsFile", ".codelens-ai/commit.md");
		fileContent = "Regra do arquivo";

		assert.equal(await loadCommitInstructions(repo), "Regra inline\n\nRegra do arquivo");

		workspaceTrusted = false;
		assert.equal(await loadCommitInstructions(repo), "Regra inline");

		workspaceTrusted = true;
		configValues.set("commit.instructionsFile", "../segredo.md");
		assert.equal(await loadCommitInstructions(repo), "Regra inline");
	});

	it("withCommitBusy impede execução concorrente e cancelCommit cancela o token ativo", async () => {
		let cancelledDuringRun = false;
		await withCommitBusy(async (token) => {
			const concurrent = await withCommitBusy(async () => "segundo");
			assert.equal(concurrent, undefined);
			cancelCommit();
			cancelledDuringRun = token.isCancellationRequested;
		});

		assert.equal(cancelledDuringRun, true);
		assert.equal(infoMessages.length, 1);
		assert.deepEqual(
			commandsExecuted.filter((c) => c.cmd === "setContext").map((c) => c.args[1]),
			[true, false]
		);
	});
});
