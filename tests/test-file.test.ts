import { describe, expect, it } from "vitest";
import { compactExistingTestContent, defaultTestFilePath, detectTestFramework, extractSourceHeader, resolveTestFileCandidates } from "../src/utils/test-file";

describe("utils/test-file", () => {
	it("resolve caminhos de teste para TypeScript e JavaScript", () => {
		const tsCandidates = resolveTestFileCandidates("src/utils/providers.ts", "typescript");
		expect(tsCandidates[0]).toBe("tests/utils/providers.test.ts");
		expect(tsCandidates).toContain("tests/providers.test.ts");
		expect(tsCandidates).toContain("src/utils/providers.test.ts");
		expect(tsCandidates).toContain("src/utils/__tests__/providers.test.ts");
		expect(defaultTestFilePath("src/utils/providers.ts", "typescript")).toBe("tests/utils/providers.test.ts");

		expect(defaultTestFilePath("src/Button.tsx", "typescriptreact")).toBe("tests/Button.test.tsx");
		expect(defaultTestFilePath("src/helper.js", "javascript")).toBe("tests/helper.test.js");
	});

	it("resolve caminhos de teste para Python, Go, PHP, C#, Java, Kotlin, Rust e Dart", () => {
		expect(defaultTestFilePath("src/billing/calc.py", "python")).toBe("tests/billing/test_calc.py");
		expect(defaultTestFilePath("pkg/server/handler.go", "go")).toBe("pkg/server/handler_test.go");
		expect(defaultTestFilePath("app/Services/Order.php", "php")).toBe("tests/Services/OrderTest.php");
		expect(defaultTestFilePath("src/Domain/Invoice.cs", "csharp")).toBe("tests/Domain/InvoiceTests.cs");
		expect(defaultTestFilePath("src/main/java/com/acme/App.java", "java")).toBe("src/test/java/com/acme/AppTest.java");
		expect(defaultTestFilePath("src/main/kotlin/com/acme/App.kt", "kotlin")).toBe("src/test/kotlin/com/acme/AppTest.kt");
		expect(defaultTestFilePath("src/parser.rs", "rust")).toBe("tests/parser_test.rs");
		expect(defaultTestFilePath("lib/utils/math.dart", "dart")).toBe("test/utils/math_test.dart");
	});

	it("normaliza barras Windows e usa fallback padrão para linguagens desconhecidas", () => {
		expect(defaultTestFilePath("src\\core\\config.ts", "typescript")).toBe("tests/core/config.test.ts");
		expect(defaultTestFilePath("src/foo.rb", "ruby")).toBe("tests/foo.test.rb");
	});

	it("detectTestFramework identifica Vitest, Jest, Mocha, node:test, Pest, PHPUnit, pytest e go test", () => {
		expect(detectTestFramework("package.json", JSON.stringify({ devDependencies: { vitest: "^5.0.0" } }))?.name).toBe("Vitest");
		expect(detectTestFramework("package.json", JSON.stringify({ devDependencies: { jest: "^29.0.0" } }))?.name).toBe("Jest");
		expect(detectTestFramework("package.json", JSON.stringify({ scripts: { test: "mocha" } }))?.name).toBe("Mocha");
		expect(detectTestFramework("package.json", JSON.stringify({ scripts: { test: "node --test" } }))?.name).toBe("node:test");
		expect(detectTestFramework("package.json", "{invalido")).toBeUndefined();
		expect(detectTestFramework("composer.json", '{"require-dev":{"pestphp/pest":"^3.0"}}')?.name).toBe("Pest");
		expect(detectTestFramework("composer.json", '{"require-dev":{"phpunit/phpunit":"^11.0"}}')?.name).toBe("PHPUnit");
		expect(detectTestFramework("pyproject.toml", "[tool.pytest.ini_options]"))?.toMatchObject({ name: "pytest" });
		expect(detectTestFramework("go.mod", "module example.com/app")?.name).toBe("go test");
		expect(detectTestFramework("Cargo.toml", "[package]")).toBeUndefined();
	});

	it("extractSourceHeader extrai imports anteriores ao símbolo e compactExistingTestContent resume arquivos grandes", () => {
		const lines = [
			'import * as vscode from "vscode";',
			'import { cfg } from "../core/config";',
			"const x = 1;",
			"export function run() { return x; }",
		];
		expect(extractSourceHeader(lines, 3)).toBe('import * as vscode from "vscode";\nimport { cfg } from "../core/config";');
		expect(extractSourceHeader(lines, 0)).toBe("");

		expect(compactExistingTestContent("curto", 100)).toBe("curto");
		const big = `${"import { a } from 'a';\n".repeat(20)}${"it('t', () => {});\n".repeat(40)}`;
		const compacted = compactExistingTestContent(big, 600);
		expect(compacted).toContain("trecho intermediário omitido");
		expect(compacted.startsWith("import { a } from 'a';")).toBe(true);
		expect(compacted.endsWith("it('t', () => {});")).toBe(true);
	});
});
