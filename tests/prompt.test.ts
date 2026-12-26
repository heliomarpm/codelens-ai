import * as assert from "node:assert/strict";
import { describe, it } from "vitest";
import { formatHint, isQuotaError, renderPromptTemplate, resolveActionVia, splitLines } from "../src/utils/prompt";

describe("prompt", () => {
	it("splitLines normaliza LF e CRLF", () => {
		assert.deepEqual(splitLines("a\nb\nc"), ["a", "b", "c"]);
		assert.deepEqual(splitLines("a\r\nb\r\nc"), ["a", "b", "c"]);
	});

	it("renderPromptTemplate interpola variáveis conhecidas e remove desconhecidas", () => {
		const out = renderPromptTemplate("{{language}}|{{name}}|{{file}}|{{input}}|{{unknown}}\n{{code}}", {
			code: "const x = 1;",
			language: "typescript",
			file: "src/a.ts",
			name: "fn",
			input: "simplificar",
		});
		assert.equal(out, "typescript|fn|src/a.ts|simplificar|\nconst x = 1;");
	});

	it("renderPromptTemplate trata input omitido como vazio", () => {
		assert.equal(
			renderPromptTemplate("[{{input}}]", {
				code: "",
				language: "ts",
				file: "a.ts",
				name: "a",
			}),
			"[]"
		);
	});

	it("formatHint adapta o texto conforme withExplanation", () => {
		assert.ok(formatHint("replace", true).includes("explicação curta em português"));
		assert.ok(formatHint("doc", false).includes("SOMENTE com um único bloco de código"));
		assert.ok(formatHint("newFile", false).includes("o arquivo de testes completo"));
	});

	it("resolveActionVia respeita via explícito e aplica padrão por type", () => {
		assert.equal(resolveActionVia({ via: "direct", type: "replace" }), "direct");
		assert.equal(resolveActionVia({ via: "chat", type: "doc" }), "chat");
		assert.equal(resolveActionVia({ type: "doc" }), "direct");
		assert.equal(resolveActionVia({ type: "newFile" }), "direct");
		assert.equal(resolveActionVia({ type: "replace" }), "chat");
		assert.equal(resolveActionVia({}), "chat");
	});

	it("isQuotaError identifica mensagens de cota e limite", () => {
		assert.equal(isQuotaError("quota exceeded"), true);
		assert.equal(isQuotaError("credit limit reached"), true);
		assert.equal(isQuotaError("network failure"), false);
	});
});
