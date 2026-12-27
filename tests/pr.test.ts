import { describe, expect, it } from "vitest";
import { buildPrPrompt } from "../src/commands/pr";

describe("commands/pr", () => {
	it("buildPrPrompt gera prompt em português com commits e diffStat", () => {
		const prompt = buildPrPrompt({
			baseRef: "main",
			headRef: "feat/pr-desc",
			commits: ["feat: adicionar geração de PR", "test: cobrir buildPrPrompt"],
			diffStat: " src/commands/pr.ts | 50 +++++\n 1 file changed, 50 insertions(+)",
			language: "pt-BR",
		});

		expect(prompt).toContain("`main..feat/pr-desc`");
		expect(prompt).toContain("## Resumo");
		expect(prompt).toContain("## Mudanças");
		expect(prompt).toContain("## Como testar");
		expect(prompt).toContain("português do Brasil");
		expect(prompt).toContain("- feat: adicionar geração de PR");
		expect(prompt).toContain("src/commands/pr.ts | 50 +++++");
	});

	it("buildPrPrompt suporta inglês, auto e listas vazias", () => {
		const en = buildPrPrompt({
			baseRef: "v1.0.0",
			commits: [],
			diffStat: "   ",
			language: "en",
		});
		expect(en).toContain("`v1.0.0..HEAD`");
		expect(en).toContain("## Summary");
		expect(en).toContain("em inglês");
		expect(en).toContain("(nenhum commit listado)");
		expect(en).toContain("(sem estatísticas de diff)");

		const auto = buildPrPrompt({
			baseRef: "develop",
			commits: ["fix: bug"],
			diffStat: "a.ts | 2 +-",
			language: "auto",
		});
		expect(auto).toContain("mesmo idioma predominante");
	});
});
