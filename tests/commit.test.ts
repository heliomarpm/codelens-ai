import * as assert from "node:assert/strict";
import { describe, it } from "vitest";
import { buildCommitPrompt, condenseDiff, fallbackMessage, parseCommitJson, renderCommit, stripEmoji, wrapText } from "../src/commands/commit";

const on = { useEmoji: true, emojiPosition: "afterColon" as const };
const off = { useEmoji: false, emojiPosition: "afterColon" as const };

describe("commit", () => {
	it("parseCommitJson normaliza e valida resposta JSON", () => {
		const ok = parseCommitJson('Claro:\n```json\n{"type":"FEAT","scope":"API Core!","subject":"adiciona x.","body":null,"breaking":false}\n```');
		assert.deepEqual(ok, {
			type: "feat",
			scope: "api-core",
			subject: "adiciona x.",
			body: undefined,
			breaking: false,
			breakingDescription: undefined,
			footers: undefined,
			atomicWarning: undefined,
		});
		assert.equal(parseCommitJson("sem json"), undefined);
		assert.equal(parseCommitJson('{"type":"feat"}'), undefined);
		assert.equal(parseCommitJson('{"type":"xyz","subject":"a","breaking":"true","breakingDescription":"b"}')!.type, "chore");
		assert.equal(parseCommitJson('{"type":"fix","subject":"a","breaking":"true","breakingDescription":"b"}')!.breaking, true);
	});

	it("renderCommit aplica emoji, breaking change e quebra de linha", () => {
		const base = { type: "feat" as const, scope: "core", subject: "adiciona suporte a X.", breaking: false };
		assert.equal(renderCommit(base, on), "feat(core): ✨ adiciona suporte a X");
		assert.equal(renderCommit(base, { useEmoji: true, emojiPosition: "beforeType" }), "✨ feat(core): adiciona suporte a X");
		assert.equal(renderCommit(base, off), "feat(core): adiciona suporte a X");
		// o liga/desliga se sobrepõe a emoji vindo do modelo ou das instruções
		assert.equal(renderCommit({ ...base, subject: "🚀 adiciona X" }, off), "feat(core): adiciona X");
		assert.equal(renderCommit({ ...base, subject: "🚀 adiciona X" }, on), "feat(core): ✨ adiciona X");
		// tipo repetido no assunto
		assert.equal(renderCommit({ ...base, subject: "feat(core): adiciona X" }, off), "feat(core): adiciona X");
		// sem escopo
		assert.equal(renderCommit({ ...base, scope: undefined }, off), "feat: adiciona suporte a X");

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
		assert.equal(br, "feat(api)!: 💥 remove endpoint antigo\n\nMotivo.\n\nBREAKING CHANGE: use /v2 no lugar de /v1");
		assert.equal(renderCommit({ type: "fix", subject: "muda formato", breaking: true }, off), "fix!: muda formato\n\nBREAKING CHANGE: muda formato");

		// corpo com quebra de linha em 72 e itens de lista
		const long = renderCommit({ ...base, body: "- " + "palavra ".repeat(30).trim() }, off);
		for (const l of long.split("\n")) assert.ok(l.length <= 72, `linha longa: ${l.length}`);
		assert.ok(
			long
				.split("\n")
				.slice(2)
				.every((l) => l.startsWith("- ") || l.startsWith("  "))
		);
		assert.equal(wrapText("curto"), "curto");

		assert.equal(stripEmoji("ok 🚀 ✅ pronto"), "ok pronto");
		assert.equal(fallbackMessage("```\nfeat: ✨ x\n```", false), "feat: x");
		assert.equal(fallbackMessage("feat: ✨ x", true), "feat: ✨ x");
	});

	it("condenseDiff ignora lockfiles/binários e trunca", () => {
		const f = (p: string, body: string) => `diff --git a/${p} b/${p}\nindex 1..2 100644\n--- a/${p}\n+++ b/${p}\n@@ -1 +1 @@\n${body}\n`;
		const diff =
			f("src/a.ts", "-a\n+b") +
			f("package-lock.json", "+x") +
			"diff --git a/logo.png b/logo.png\nBinary files a/logo.png and b/logo.png differ\n" +
			f("src/grande.ts", "+" + "x".repeat(9000));
		const c = condenseDiff(diff, 6000);
		assert.equal(c.summary.length, 4);
		assert.deepEqual(c.omitted.map((o) => o.path).sort(), ["logo.png", "package-lock.json"]);
		assert.equal(c.truncated, true);
		assert.ok(c.text.includes("src/a.ts") && c.text.length <= 6500);
		assert.ok(c.summary[0].includes("+1 −1"));
	});

	it("buildCommitPrompt inclui contexto, idioma e diff", () => {
		const f = (p: string, body: string) => `diff --git a/${p} b/${p}\nindex 1..2 100644\n--- a/${p}\n+++ b/${p}\n@@ -1 +1 @@\n${body}\n`;
		const diff =
			f("src/a.ts", "-a\n+b") +
			f("package-lock.json", "+x") +
			"diff --git a/logo.png b/logo.png\nBinary files a/logo.png and b/logo.png differ\n" +
			f("src/grande.ts", "+" + "x".repeat(9000));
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
		assert.ok(p.includes("português do Brasil") && p.includes("ABC-123") && p.includes("Sempre cite o ticket.") && p.includes("<diff>"));
		assert.ok(p.includes("novo.ts") && p.includes("package-lock.json (arquivo gerado"));
		assert.ok(buildCommitPrompt({ diff: c, language: "en", bodyMode: "never" }).includes("em inglês"));
		assert.ok(buildCommitPrompt({ diff: c, language: "auto", bodyMode: "always" }).includes("mesmo idioma"));
	});
});
