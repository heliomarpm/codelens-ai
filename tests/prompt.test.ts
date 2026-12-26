import { describe, expect, it } from "vitest";
import { formatHint, isQuotaError, renderPromptTemplate, resolveActionVia, splitLines } from "../src/utils/prompt";

describe("prompt", () => {
	it("splitLines normaliza LF e CRLF", () => {
		expect(splitLines("a\nb\nc")).toEqual(["a", "b", "c"]);
		expect(splitLines("a\r\nb\r\nc")).toEqual(["a", "b", "c"]);
	});

	it("renderPromptTemplate interpola variáveis conhecidas e remove desconhecidas", () => {
		const out = renderPromptTemplate("{{language}}|{{name}}|{{file}}|{{input}}|{{unknown}}\n{{code}}", {
			code: "const x = 1;",
			language: "typescript",
			file: "src/a.ts",
			name: "fn",
			input: "simplificar",
		});
		expect(out).toBe("typescript|fn|src/a.ts|simplificar|\nconst x = 1;");
	});

	it("renderPromptTemplate trata input omitido como vazio", () => {
		expect(
			renderPromptTemplate("[{{input}}]", {
				code: "",
				language: "ts",
				file: "a.ts",
				name: "a",
			})
		).toBe("[]");
	});

	it("formatHint adapta o texto conforme withExplanation", () => {
		expect(formatHint("replace", true)).toContain("explicação curta em português");
		expect(formatHint("doc", false)).toContain("SOMENTE com um único bloco de código");
		expect(formatHint("newFile", false)).toContain("o arquivo de testes completo");
	});

	it("resolveActionVia respeita via explícito e aplica padrão por type", () => {
		expect(resolveActionVia({ via: "direct", type: "replace" })).toBe("direct");
		expect(resolveActionVia({ via: "chat", type: "doc" })).toBe("chat");
		expect(resolveActionVia({ type: "doc" })).toBe("direct");
		expect(resolveActionVia({ type: "newFile" })).toBe("direct");
		expect(resolveActionVia({ type: "replace" })).toBe("chat");
		expect(resolveActionVia({})).toBe("chat");
	});

	it("isQuotaError identifica mensagens de cota e limite", () => {
		expect(isQuotaError("quota exceeded")).toBe(true);
		expect(isQuotaError("credit limit reached")).toBe(true);
		expect(isQuotaError("network failure")).toBe(false);
	});
});
