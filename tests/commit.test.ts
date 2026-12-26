import { describe, expect, it } from "vitest";
import { buildCommitPrompt, condenseDiff, fallbackMessage, parseCommitJson, renderCommit, stripEmoji, wrapText } from "../src/commands/commit";

const on = { useEmoji: true, emojiPosition: "afterColon" as const };
const off = { useEmoji: false, emojiPosition: "afterColon" as const };

describe("commit", () => {
	it("parseCommitJson normaliza e valida resposta JSON", () => {
		const ok = parseCommitJson('Claro:\n```json\n{"type":"FEAT","scope":"API Core!","subject":"adiciona x.","body":null,"breaking":false}\n```');
		expect(ok).toEqual({
			type: "feat",
			scope: "api-core",
			subject: "adiciona x.",
			body: undefined,
			breaking: false,
			breakingDescription: undefined,
			footers: undefined,
			atomicWarning: undefined,
		});
		expect(parseCommitJson("sem json")).toBeUndefined();
		expect(parseCommitJson('{"type":"feat"}')).toBeUndefined();
		expect(parseCommitJson('{"type":"xyz","subject":"a","breaking":"true","breakingDescription":"b"}')?.type).toBe("chore");
		expect(parseCommitJson('{"type":"fix","subject":"a","breaking":"true","breakingDescription":"b"}')?.breaking).toBe(true);
	});

	it("renderCommit aplica emoji, breaking change e quebra de linha", () => {
		const base = { type: "feat" as const, scope: "core", subject: "adiciona suporte a X.", breaking: false };
		expect(renderCommit(base, on)).toBe("feat(core): ✨ adiciona suporte a X");
		expect(renderCommit(base, { useEmoji: true, emojiPosition: "beforeType" })).toBe("✨ feat(core): adiciona suporte a X");
		expect(renderCommit(base, off)).toBe("feat(core): adiciona suporte a X");
		// o liga/desliga se sobrepõe a emoji vindo do modelo ou das instruções
		expect(renderCommit({ ...base, subject: "🚀 adiciona X" }, off)).toBe("feat(core): adiciona X");
		expect(renderCommit({ ...base, subject: "🚀 adiciona X" }, on)).toBe("feat(core): ✨ adiciona X");
		// tipo repetido no assunto
		expect(renderCommit({ ...base, subject: "feat(core): adiciona X" }, off)).toBe("feat(core): adiciona X");
		// sem escopo
		expect(renderCommit({ ...base, scope: undefined }, off)).toBe("feat: adiciona suporte a X");

		// breaking change: "!" + rodapé + 💥, sem duplicar o rodapé do corpo
		const br = renderCommit(
			{
				type: "feat",
				scope: "api",
				subject: "remove endpoint antigo",
				body: "Motivo.\nBREAKING CHANGE: duplicado",
				breaking: true,
				breakingDescription: "use /v2 no lugar de /v1",
			},
			on
		);
		expect(br).toBe("feat(api)!: 💥 remove endpoint antigo\n\nMotivo.\n\nBREAKING CHANGE: use /v2 no lugar de /v1");
		expect(renderCommit({ type: "fix", subject: "muda formato", breaking: true }, off)).toBe("fix!: muda formato\n\nBREAKING CHANGE: muda formato");

		// corpo com quebra de linha em 72 e itens de lista
		const long = renderCommit({ ...base, body: `- ${"palavra ".repeat(30).trim()}` }, off);
		for (const l of long.split("\n")) expect(l.length).toBeLessThanOrEqual(72);
		expect(
			long
				.split("\n")
				.slice(2)
				.every((l) => l.startsWith("- ") || l.startsWith("  "))
		).toBe(true);
		expect(wrapText("curto")).toBe("curto");

		expect(stripEmoji("ok 🚀 ✅ pronto")).toBe("ok pronto");
		expect(stripEmoji("♻️ refactor ⚡️ perf")).toBe("refactor perf");
		expect(stripEmoji("dev 👨‍💻 release 🇧🇷 1️⃣")).toBe("dev release 1");
		expect(stripEmoji("texto limpo sem emoji")).toBe("texto limpo sem emoji");
		expect(fallbackMessage("```\nfeat: ✨ x\n```", false)).toBe("feat: x");
		expect(fallbackMessage("feat: ✨ x", true)).toBe("feat: ✨ x");
	});

	it("condenseDiff ignora lockfiles/binários e trunca", () => {
		const f = (p: string, body: string) => `diff --git a/${p} b/${p}\nindex 1..2 100644\n--- a/${p}\n+++ b/${p}\n@@ -1 +1 @@\n${body}\n`;
		const diff =
			f("src/a.ts", "-a\n+b") +
			f("package-lock.json", "+x") +
			"diff --git a/logo.png b/logo.png\nBinary files a/logo.png and b/logo.png differ\n" +
			f("src/grande.ts", `+${"x".repeat(9000)}`);
		const c = condenseDiff(diff, 6000);
		expect(c.summary).toHaveLength(4);
		expect(c.omitted.map((o) => o.path).sort()).toEqual(["logo.png", "package-lock.json"]);
		expect(c.truncated).toBe(true);
		expect(c.text).toContain("src/a.ts");
		expect(c.text.length).toBeLessThanOrEqual(6500);
		expect(c.summary[0]).toContain("+1 −1");
	});

	it("buildCommitPrompt inclui contexto, idioma e diff", () => {
		const f = (p: string, body: string) => `diff --git a/${p} b/${p}\nindex 1..2 100644\n--- a/${p}\n+++ b/${p}\n@@ -1 +1 @@\n${body}\n`;
		const diff =
			f("src/a.ts", "-a\n+b") +
			f("package-lock.json", "+x") +
			"diff --git a/logo.png b/logo.png\nBinary files a/logo.png and b/logo.png differ\n" +
			f("src/grande.ts", `+${"x".repeat(9000)}`);
		const c = condenseDiff(diff, 6000);
		const p = buildCommitPrompt({
			diff: c,
			branch: "feat/ABC-123-x",
			recent: ["feat: a"],
			language: "pt-BR",
			bodyMode: "auto",
			instructions: "Sempre cite o ticket.",
			extraFiles: ["novo.ts"],
		});
		expect(p).toContain("português do Brasil");
		expect(p).toContain("ABC-123");
		expect(p).toContain("Sempre cite o ticket.");
		expect(p).toContain("<diff>");
		expect(p).toContain("novo.ts");
		expect(p).toContain("package-lock.json (arquivo gerado");
		expect(buildCommitPrompt({ diff: c, language: "en", bodyMode: "never" })).toContain("em inglês");
		expect(buildCommitPrompt({ diff: c, language: "auto", bodyMode: "always" })).toContain("mesmo idioma");
	});
});
