import { describe, expect, it } from "vitest";
import {
	applyLineEdit,
	buildDocEdit,
	buildReplaceEdit,
	declarationTop,
	dedent,
	extractCode,
	findDocAbove,
	findPyDocstring,
	identOf,
	indentBlock,
	indentOf,
	isFunctionLikeDecl,
	isTestSymbol,
	signatureLine,
	splitAnswer,
} from "../src/utils/text";

describe("text", () => {
	it("detecta assinatura, docblock e edições em PHP, C# e Python", () => {
		const php = [
			"class Funcoes", // 0
			"{", // 1
			"    /**", // 2
			"     * Converte para centavos.", // 3
			"     * @example Funcoes::toCents(1.5);", // 4
			"     */", // 5
			"    public static function toCents(float $v): int", // 6
			"    {", // 7
			"        return (int) round($v * 100);", // 8
			"    }", // 9
			"}", // 10
		];
		// provedor que inclui o docblock no range e põe a selection no docblock
		expect(signatureLine(php, 2, 9, 2, "toCents")).toBe(6);
		expect(signatureLine(php, 2, 9, 6, "toCents")).toBe(6);
		expect(declarationTop(php, 6)).toBe(6);
		expect(findDocAbove(php, 6)).toEqual({ start: 2, end: 5 });

		// doc: substitui o docblock existente
		const docEdit = buildDocEdit(php, 6, 6, 9, "php", "/**\n * Novo.\n */");
		expect(docEdit).toEqual({ start: 2, end: 5, text: "    /**\n     * Novo.\n     */" });
		expect(applyLineEdit(php, docEdit).slice(0, 6)).toEqual(["class Funcoes", "{", "    /**", "     * Novo.", "     */", "    public static function toCents(float $v): int"]);

		// replace: preserva docblock (fica fora do range) e reindenta
		const rep = buildReplaceEdit(php, 6, 9, "public static function toCents(float $v): int\n{\n    return (int) round($v * 100);\n}");
		expect(rep.start).toBe(6);
		expect(applyLineEdit(php, rep).join("\n")).toContain("     * Converte para centavos.");
		expect(applyLineEdit(php, rep)[6]).toBe("    public static function toCents(float $v): int");

		// --- C#: atributo entre docblock e assinatura; /// docs
		const cs = [
			"    /// <summary>x</summary>", // 0
			"    [Fact]", // 1
			"    public void Foo()", // 2
			"    {", // 3
			"    }", // 4
		];
		expect(declarationTop(cs, 2)).toBe(1);
		expect(findDocAbove(cs, 1)).toEqual({ start: 0, end: 0 });
		const none = ["class A {", "    void M()", "    {", "    }", "}"];
		expect(buildDocEdit(none, 1, 1, 3, "csharp", "/// <summary>m</summary>")).toEqual({ start: 1, end: 0, text: "    /// <summary>m</summary>" });

		// --- Python
		const py = ["def f(a,", "      b):", '    """Antiga."""', "    return a", ""];
		const info = findPyDocstring(py, 0, 3);
		expect(info.sigEnd).toBe(1);
		expect(info.doc).toEqual({ start: 2, end: 2 });
		expect(buildDocEdit(py, 0, 0, 3, "python", '"""Nova."""')).toEqual({ start: 2, end: 2, text: '    """Nova."""' });
		const py2 = ["def g():", "    return 1"];
		expect(buildDocEdit(py2, 0, 0, 1, "python", '"""G."""')).toEqual({ start: 1, end: 0, text: '    """G."""' });
		const pyMulti = ["def h():", '    """', "    Linha 1", "    Linha 2", '    """', "    return 1"];
		expect(findPyDocstring(pyMulti, 0, 5).doc).toEqual({ start: 1, end: 4 });
		// signatureLine fallback quando ident não está presente
		expect(signatureLine(["// comentario", "const a = 1;"], 0, 1, 5, "inexistente")).toBe(1);
	});

	it("extrai código, dedenta, identifica testes e declarações de função", () => {
		expect(extractCode("Claro!\n```php\n<?php\necho 1;\n```\nfim")).toBe("<?php\necho 1;");
		expect(extractCode("```ts\nlet a = 1;\n")).toBe("let a = 1;");
		expect(extractCode("sem cerca")).toBe("sem cerca");

		// Regressão: JSDoc com @example contendo crases triplas (` * ```ts ... * ``` `) não pode truncar o comentário
		const jsdocWithExample = [
			"```ts",
			"/**",
			" * Determina o provedor atual.",
			" * @example",
			" * ```ts",
			" * const p = currentProvider();",
			" * ```",
			" */",
			"```",
			"Explicação curta.",
		].join("\n");
		const expectedDoc = ["/**", " * Determina o provedor atual.", " * @example", " * ```ts", " * const p = currentProvider();", " * ```", " */"].join("\n");
		expect(extractCode(jsdocWithExample)).toBe(expectedDoc);
		expect(splitAnswer(jsdocWithExample)).toEqual({ code: expectedDoc, explanation: "Explicação curta." });

		// Cerca externa de 4 crases contendo cerca interna de 3 crases em linha própria
		const fourBackticks = ["````md", "exemplo:", "```ts", "const x = 1;", "```", "````"].join("\n");
		expect(extractCode(fourBackticks)).toBe(["exemplo:", "```ts", "const x = 1;", "```"].join("\n"));
		expect(dedent("    a\n      b\n\n    c")).toBe("a\n  b\n\nc");
		expect(indentBlock("a\n\nb", "  ")).toBe("  a\n\n  b");
		expect(identOf("toCents(float) : int")).toBe("toCents");
		const sa = splitAnswer("```php\nfoo();\n```\n- mudou X\n- mudou Y");
		expect(sa.code).toBe("foo();");
		expect(sa.explanation).toBe("- mudou X\n- mudou Y");
		expect(splitAnswer("só texto")).toEqual({ code: "", explanation: "só texto" });
		expect(splitAnswer("Segue:\n```ts\nlet a;\n").code).toBe("let a;");
		expect(isTestSymbol(["    /**", "     * @test", "     */", "    public function toCents()"], 3, 3, "toCents")).toBe(true);
		expect(isTestSymbol(["    #[Test]", "    public function foo()"], 0, 1, "foo")).toBe(true);
		expect(isTestSymbol(["    [Fact]", "    public void Foo()"], 0, 1, "Foo")).toBe(true);
		expect(isTestSymbol(["    public function toCents()"], 0, 0, "toCents")).toBe(false);
		expect(isTestSymbol(["    public function testToCents()"], 0, 0, "testToCents")).toBe(true);
		expect(isTestSymbol(["class VendaDetailTest"], 0, 0, "VendaDetailTest")).toBe(true);
		expect(isTestSymbol(["class Funcoes"], 0, 0, "Funcoes")).toBe(false);
		expect(isTestSymbol(["function contest()"], 0, 0, "contest")).toBe(false);
		expect(isTestSymbol(["    /** Docs */", "    public function run()"], 0, 1, "run")).toBe(false);
		expect(isFunctionLikeDecl(["export const To = {", "  dictionary<T>(j: T) {", "    return j;", "  },", "};"], 0, 4)).toBe(false);
		expect(isFunctionLikeDecl(["const config = {", "  a: () => 1,", "};"], 0, 2)).toBe(false);
		expect(isFunctionLikeDecl(["export const fn = (a: number) => {", "  return a;", "};"], 0, 2)).toBe(true);
		expect(isFunctionLikeDecl(["export const fn = async (", "  a: number,", "  b: number", ") => {", "  return a + b;", "};"], 0, 5)).toBe(true);
		expect(isFunctionLikeDecl(["  foo: (x) => {", "    return x;", "  },"], 0, 2)).toBe(true);
		expect(isFunctionLikeDecl(["const f = function (a) {", "  return a;", "};"], 0, 2)).toBe(true);
		expect(isFunctionLikeDecl(['const url = "x";'], 0, 0)).toBe(false);

		// bordas adicionais: identOf sem identificador, indentOf undefined, findDocAbove em top=0 / sem docblock, dedent vazio
		expect(identOf("!!!")).toBe("!!!");
		expect(indentOf(undefined)).toBe("");
		expect(findDocAbove(["function a() {}"], 0)).toBeUndefined();
		expect(findDocAbove(["/* bloco comum */", "function a() {}"], 1)).toBeUndefined();
		expect(dedent("\n   \n")).toBe("\n   \n");
		expect(isTestSymbol(["/* @test */", "function foo() {}"], 1, 1, "foo")).toBe(false);
		expect(isTestSymbol(["/** doc */", "function foo() {}"], 1, 1, "foo")).toBe(false);
		expect(findPyDocstring(["def f():", "    ", "    return 1"], 0, 2).doc).toBeUndefined();
	});
});
