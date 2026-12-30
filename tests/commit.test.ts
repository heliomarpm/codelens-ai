import { describe, expect, it } from "vitest";
import {
	buildCommitPrompt,
	buildPlanPrompt,
	condenseDiff,
	detectEmojiStyle,
	fallbackMessage,
	isSecretPath,
	parseCommitJson,
	parsePlanDoc,
	parsePlanJson,
	renderCommit,
	renderPlanDoc,
	stripEmoji,
	ticketFromBranch,
	validatePlanFiles,
	wrapText,
} from "../src/commands/commit";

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
		expect(parseCommitJson("{nao-e-json-valido}")).toBeUndefined();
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

		// quando o limite total é atingido, omite os arquivos restantes por limite de tamanho
		const tight = condenseDiff(f("src/one.ts", `+${"a".repeat(200)}`) + f("src/two.ts", `+${"b".repeat(200)}`), 260);
		expect(tight.truncated).toBe(true);
		expect(tight.omitted.some((o) => o.reason === "limite de tamanho")).toBe(true);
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
		const alwaysPrompt = buildCommitPrompt({ diff: c, language: "auto", bodyMode: "always" });
		expect(alwaysPrompt).toContain("mesmo idioma");
		expect(alwaysPrompt).toContain('iniciando com "- "');
		expect(alwaysPrompt).toContain("Nunca escreva um parágrafo único longo.");
		expect(buildCommitPrompt({ diff: c, language: "pt-BR", bodyMode: "auto" })).toContain('iniciando com "- "');
	});

	it("renderCommit trata footers, refs da branch e corpo com rodapés conhecidos", () => {
		const msg = renderCommit(
			{
				type: "feat",
				scope: "api",
				subject: "adicionar endpoint",
				body: "Motivo claro.\n\nCloses #42\nRefs: T-001",
				breaking: false,
				footers: ["Refs: T-001", "Reviewed-by: Alice", "inválido"],
			},
			{ useEmoji: false, emojiPosition: "afterColon", refs: "T-009" }
		);
		expect(msg).toContain("Motivo claro.");
		expect(msg).toContain("Closes #42");
		expect(msg).toContain("Refs: T-001");
		expect(msg).toContain("Reviewed-by: Alice");
		expect(msg).toContain("Refs: T-009");
		expect(msg).not.toContain("inválido");
	});

	it("detectEmojiStyle, ticketFromBranch e isSecretPath cobrem casos de borda", () => {
		expect(detectEmojiStyle(["feat: a", "fix: b"])).toEqual({ use: false, position: "afterColon" });
		expect(detectEmojiStyle(["✨ feat: a", "🐛 fix: b", "chore: c"])).toEqual({ use: true, position: "beforeType" });
		expect(detectEmojiStyle(["feat: ✨ a", "fix: 🐛 b", "chore: c"])).toEqual({ use: true, position: "afterColon" });
		expect(detectEmojiStyle(["feat: a", "fix: b", "chore: c"])).toEqual({ use: false, position: "afterColon" });

		expect(ticketFromBranch("feat/ABC-123-login")).toBe("ABC-123");
		expect(ticketFromBranch("T-005-fix")).toBe("T-005");
		expect(ticketFromBranch("a-1-test")).toBeUndefined();
		expect(ticketFromBranch("main")).toBeUndefined();

		expect(isSecretPath(".env")).toBe(true);
		expect(isSecretPath("config/.env.local")).toBe(true);
		expect(isSecretPath(".env.example")).toBe(false);
		expect(isSecretPath("certs/server.pem")).toBe(true);
		expect(isSecretPath("src/index.ts")).toBe(false);
	});

	it("buildPlanPrompt, parsePlanJson, renderPlanDoc, parsePlanDoc e validatePlanFiles", () => {
		const diff = condenseDiff("diff --git a/src/a.ts b/src/a.ts\n+1\n", 4000);
		const prompt = buildPlanPrompt({
			files: [{ path: "src/a.ts", status: "modificado" }],
			diff,
			newFiles: [{ path: "src/b.ts", snippet: "export const b = 1;" }],
			branch: "feat/T-10",
			recent: ["feat: prev"],
			language: "pt-BR",
			bodyMode: "auto",
			instructions: "Atômico",
			maxCommits: 4,
		});
		expect(prompt).toContain("Início do conteúdo dos arquivos novos:");
		expect(prompt).toContain("### src/b.ts");

		expect(parsePlanJson("sem json", ["src/a.ts"])).toBeUndefined();
		expect(parsePlanJson('{"commits":[]}', ["src/a.ts"])).toBeUndefined();

		const plan = parsePlanJson(
			JSON.stringify({
				commits: [
					{ files: ["src/a.ts", "SRC/A.TS", "nao-existe.ts"], type: "feat", subject: "add a", breaking: false },
					{ files: ["src/b.ts"], type: "invalid", subject: "add b", breaking: false },
				],
			}),
			["src/a.ts", "src/b.ts", "src/c.ts"]
		);
		expect(plan).toBeDefined();
		expect(plan?.commits).toHaveLength(2);
		expect(plan?.leftover).toEqual(["src/c.ts"]);
		expect(plan?.unknown).toEqual(["nao-existe.ts"]);

		const doc = renderPlanDoc([{ files: ["src/a.ts"], message: "feat: add a" }], { leftover: ["src/c.ts"], secrets: [".env"], unknown: ["nao-existe.ts"] });
		expect(doc).toContain("=== NÃO INCLUÍDOS ===");
		const parsed = parsePlanDoc(doc);
		expect(parsed.errors).toEqual([]);
		expect(parsed.commits).toEqual([{ files: ["src/a.ts"], message: "feat: add a" }]);

		const badDoc = parsePlanDoc("=== COMMIT 1 ===\n[mensagem]\noi\n=== COMMIT 2 ===\n[arquivos]\n[mensagem]\noi\n=== COMMIT 3 ===\n[arquivos]\na.ts\n[mensagem]\n   ");
		expect(badDoc.errors).toHaveLength(3);

		expect(validatePlanFiles([{ files: ["src/a.ts"] }, { files: ["src/a.ts", "src/x.ts"] }], ["src/a.ts"])).toHaveLength(2);
	});
});
