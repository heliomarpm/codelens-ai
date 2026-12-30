import { describe, expect, it } from "vitest";
import {
	buildTestCommand,
	compactExistingTestContent,
	defaultTestFilePath,
	detectTestFramework,
	extractSourceHeader,
	resolveTestFileCandidates,
} from "../src/utils/test-file";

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
		expect(detectTestFramework("composer.json", '{"require":{}}')).toBeUndefined();
		expect(detectTestFramework("package.json", JSON.stringify({ dependencies: {} }))).toBeUndefined();
		expect(detectTestFramework("pyproject.toml", "[tool.pytest.ini_options]"))?.toMatchObject({ name: "pytest" });
		expect(detectTestFramework("go.mod", "module example.com/app")?.name).toBe("go test");
		expect(detectTestFramework("Cargo.toml", "[package]")).toBeUndefined();
	});

	it("detectTestFramework detecta frameworks através de scripts no package.json", () => {
		// Arrange
		const manifestName = "package.json";
		const contentVitestScript = JSON.stringify({ scripts: { test: "vitest run" } });
		const contentJestScript = JSON.stringify({ scripts: { test: "jest" } });
		const contentMochaScript = JSON.stringify({ scripts: { test: "mocha tests/**/*.js" } });

		// Act & Assert
		expect(detectTestFramework(manifestName, contentVitestScript)).toEqual({
			name: "Vitest",
			hint: 'Importe `{ describe, it, expect, vi }` de "vitest".',
		});
		expect(detectTestFramework(manifestName, contentJestScript)).toEqual({
			name: "Jest",
			hint: "Use `describe`, `it`, `expect` e `jest.fn()` / `jest.mock()`.",
		});
		expect(detectTestFramework(manifestName, contentMochaScript)).toEqual({
			name: "Mocha",
			hint: 'Use `describe`, `it` do Mocha e `node:assert/strict` (ou biblioteca já instalada).',
		});
	});

	it("detectTestFramework retorna undefined para manifestos desconhecidos ou JSON inválido", () => {
		// Arrange
		const unknownManifest = "unknown.json";
		const content = '{"some": "data"}';
		const invalidPackageJson = "package.json";
		const invalidJsonContent = "{ invalid json }";

		// Act & Assert
		expect(detectTestFramework(unknownManifest, content)).toBeUndefined();
		expect(detectTestFramework(invalidPackageJson, invalidJsonContent)).toBeUndefined();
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

	it("buildTestCommand cobre todos os frameworks suportados e padrão", () => {
		expect(buildTestCommand("Jest", "tests/a.test.ts")).toEqual({ cmd: "npx", args: ["jest", "tests/a.test.ts"] });
		expect(buildTestCommand("Mocha", "tests/a.test.ts")).toEqual({ cmd: "npx", args: ["mocha", "tests/a.test.ts"] });
		expect(buildTestCommand("node:test", "tests/a.test.ts")).toEqual({ cmd: "node", args: ["--test", "tests/a.test.ts"] });
		expect(buildTestCommand("pytest", "tests/test_a.py")).toEqual({ cmd: "pytest", args: ["tests/test_a.py"] });
		expect(buildTestCommand("PHPUnit", "tests/ATest.php", false)).toEqual({ cmd: "vendor/bin/phpunit", args: ["tests/ATest.php"] });
		expect(buildTestCommand("PHPUnit", "tests/ATest.php", true)).toEqual({ cmd: "vendor\\bin\\phpunit.bat", args: ["tests/ATest.php"] });
		expect(buildTestCommand("Pest", "tests/ATest.php", false)).toEqual({ cmd: "vendor/bin/pest", args: ["tests/ATest.php"] });
		expect(buildTestCommand("Pest", "tests/ATest.php", true)).toEqual({ cmd: "vendor\\bin\\pest.bat", args: ["tests/ATest.php"] });
		expect(buildTestCommand("go test", "handler_test.go")).toEqual({ cmd: "go", args: ["test", "."] });
		expect(buildTestCommand("go test", "pkg/handler_test.go")).toEqual({ cmd: "go", args: ["test", "./pkg"] });
		expect(buildTestCommand("RSpec", "spec/a_spec.rb")).toBeUndefined();
	});
});
