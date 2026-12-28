import { describe, expect, it } from "vitest";
import { getCommitHistory, historyKey, MAX_COMMIT_HISTORY, type MementoLike, pushCommitHistory, saveCommitHistory } from "../src/git/commit-history";

function makeMemento(): MementoLike {
	const store = new Map<string, unknown>();
	return {
		get: <T>(key: string, defaultValue?: T) => (store.has(key) ? (store.get(key) as T) : defaultValue),
		update: async (key: string, value: unknown) => {
			store.set(key, value);
		},
	};
}

describe("git/commit-history", () => {
	it("historyKey normaliza case do caminho do repositório", () => {
		expect(historyKey("D:/Works/Repo")).toBe("codelensAi.commitHistory.d:/works/repo");
	});

	it("pushCommitHistory deduplica mensagem igual e respeita limite máximo", () => {
		const a = { message: "feat: a", label: "OpenAI", createdAt: 1 };
		const b = { message: "fix: b", label: "Groq", createdAt: 2 };
		const a2 = { message: "feat: a", label: "Codestral", createdAt: 3 };

		expect(pushCommitHistory([b, a], a2)).toEqual([a2, b]);

		const many = Array.from({ length: MAX_COMMIT_HISTORY + 3 }, (_, i) => ({
			message: `chore: item ${i}`,
			label: "Ollama",
			createdAt: i,
		}));
		const capped = many.reduce((acc, item) => pushCommitHistory(acc, item), [] as typeof many);
		expect(capped).toHaveLength(MAX_COMMIT_HISTORY);
		expect(capped[0].message).toBe(`chore: item ${MAX_COMMIT_HISTORY + 2}`);
	});

	it("saveCommitHistory e getCommitHistory persistem e filtram entradas inválidas", async () => {
		const state = makeMemento();
		expect(getCommitHistory(state, "/repo")).toEqual([]);

		await saveCommitHistory(state, "/repo", { message: "feat: primeira", label: "Copilot", createdAt: 100 });
		await saveCommitHistory(state, "/repo", { message: "fix: segunda", label: "Groq", createdAt: 200 });

		expect(getCommitHistory(state, "/repo").map((e) => e.message)).toEqual(["fix: segunda", "feat: primeira"]);

		await state.update(historyKey("/bad"), [{ invalid: true }, "texto", null]);
		expect(getCommitHistory(state, "/bad")).toEqual([]);
	});
});
