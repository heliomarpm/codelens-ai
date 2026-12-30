// Resolução pura de caminhos de arquivos de teste por linguagem e convenção (sem dependência do VS Code).

const SRC_PREFIX_RE = /^(?:src|lib|app|pkg)(?:\/|$)/i;

function splitRelPath(relativePath: string): { dir: string; base: string; ext: string } {
	const norm = relativePath.replace(/\\/g, "/").replace(/^\/+/, "");
	const slash = norm.lastIndexOf("/");
	const dir = slash >= 0 ? norm.slice(0, slash) : "";
	const file = slash >= 0 ? norm.slice(slash + 1) : norm;
	const dot = file.lastIndexOf(".");
	if (dot <= 0) return { dir, base: file, ext: "" };
	return { dir, base: file.slice(0, dot), ext: file.slice(dot + 1) };
}

function joinPosix(...parts: string[]): string {
	return parts.filter(Boolean).join("/");
}

function mirroredDir(dir: string): string {
	if (!dir) return "";
	return dir.replace(SRC_PREFIX_RE, "");
}

function dedupe(paths: string[]): string[] {
	return [...new Set(paths)];
}

/**
 * Candidatos de caminho para o arquivo de teste correspondente (em ordem de prioridade).
 * O primeiro elemento é o caminho padrão usado ao criar um arquivo novo.
 */
export function resolveTestFileCandidates(relativePath: string, languageId: string): string[] {
	const { dir, base, ext } = splitRelPath(relativePath);
	const mirror = mirroredDir(dir);
	const dotExt = ext ? `.${ext}` : "";

	switch (languageId) {
		case "typescript":
		case "typescriptreact":
		case "javascript":
		case "javascriptreact":
			return dedupe([
				joinPosix("tests", mirror, `${base}.test${dotExt}`),
				joinPosix("tests", `${base}.test${dotExt}`),
				joinPosix("tests", mirror, `${base}.spec${dotExt}`),
				joinPosix("tests", `${base}.spec${dotExt}`),
				joinPosix(dir, `${base}.test${dotExt}`),
				joinPosix(dir, "__tests__", `${base}.test${dotExt}`),
				joinPosix(dir, `${base}.spec${dotExt}`),
				joinPosix(dir, "__tests__", `${base}.spec${dotExt}`),
			]);
		case "python":
			return dedupe([
				joinPosix("tests", mirror, `test_${base}.py`),
				joinPosix("tests", `test_${base}.py`),
				joinPosix("tests", mirror, `${base}_test.py`),
				joinPosix(dir, `test_${base}.py`),
				joinPosix(dir, `${base}_test.py`),
			]);
		case "go":
			return dedupe([joinPosix(dir, `${base}_test.go`)]);
		case "php":
			return dedupe([
				joinPosix("tests", mirror, `${base}Test.php`),
				joinPosix("tests", `${base}Test.php`),
				joinPosix("test", mirror, `${base}Test.php`),
				joinPosix(dir, `${base}Test.php`),
			]);
		case "csharp":
			return dedupe([
				joinPosix("tests", mirror, `${base}Tests.cs`),
				joinPosix("tests", mirror, `${base}Test.cs`),
				joinPosix("tests", `${base}Tests.cs`),
				joinPosix(dir, `${base}Tests.cs`),
			]);
		case "java":
		case "kotlin": {
			const testDir = dir.includes("src/main/") ? dir.replace("src/main/", "src/test/") : joinPosix("tests", mirror);
			const fileExt = ext || (languageId === "kotlin" ? "kt" : "java");
			return dedupe([
				joinPosix(testDir, `${base}Test.${fileExt}`),
				joinPosix("tests", `${base}Test.${fileExt}`),
				joinPosix(dir, `${base}Test.${fileExt}`),
			]);
		}
		case "rust":
			return dedupe([
				joinPosix("tests", mirror, `${base}_test.rs`),
				joinPosix("tests", `${base}_test.rs`),
				joinPosix("tests", `${base}.rs`),
			]);
		case "dart": {
			const dartDir = dir.replace(/^lib\/?/i, "");
			return dedupe([
				joinPosix("test", dartDir, `${base}_test.dart`),
				joinPosix("test", `${base}_test.dart`),
			]);
		}
		default:
			return dedupe([
				joinPosix("tests", mirror, `${base}.test${dotExt}`),
				joinPosix("tests", `${base}.test${dotExt}`),
				joinPosix(dir, `${base}.test${dotExt}`),
			]);
	}
}

export function defaultTestFilePath(relativePath: string, languageId: string): string {
	return resolveTestFileCandidates(relativePath, languageId)[0];
}

export interface TestFrameworkInfo {
	name: string;
	hint: string;
}

/** Detecta o framework de testes a partir do manifesto do projeto (zero I/O, fácil de testar). */
export function detectTestFramework(manifestName: string, content: string): TestFrameworkInfo | undefined {
	const name = manifestName.toLowerCase();
	if (name === "package.json") {
		try {
			const pkg = JSON.parse(content) as {
				dependencies?: Record<string, string>;
				devDependencies?: Record<string, string>;
				scripts?: Record<string, string>;
			};
			const deps = { ...pkg.dependencies, ...pkg.devDependencies };
			const testScript = pkg.scripts?.test ?? "";
			if ("vitest" in deps || /vitest/i.test(testScript)) {
				return { name: "Vitest", hint: 'Importe `{ describe, it, expect, vi }` de "vitest".' };
			}
			if ("jest" in deps || /jest/i.test(testScript)) {
				return { name: "Jest", hint: "Use `describe`, `it`, `expect` e `jest.fn()` / `jest.mock()`." };
			}
			if ("mocha" in deps || /mocha/i.test(testScript)) {
				return { name: "Mocha", hint: 'Use `describe`, `it` do Mocha e `node:assert/strict` (ou biblioteca já instalada).' };
			}
			if (/node\s+--test/i.test(testScript)) {
				return { name: "node:test", hint: 'Importe `{ describe, it }` de "node:test" e `assert` de "node:assert/strict".' };
			}
		} catch {
			return undefined;
		}
		return undefined;
	}
	if (name === "composer.json") {
		if (/"pestphp\/pest"/i.test(content)) return { name: "Pest", hint: "Use sintaxe Pest (`it(...)`, `expect(...)`)." };
		if (/"phpunit\/phpunit"/i.test(content)) return { name: "PHPUnit", hint: "Estenda `PHPUnit\\Framework\\TestCase`." };
		return undefined;
	}
	if (name === "pyproject.toml" && /\bpytest\b/i.test(content)) {
		return { name: "pytest", hint: "Use funções `test_*` e `assert` do pytest." };
	}
	if (name === "go.mod") {
		return { name: "go test", hint: 'Use o pacote padrão `"testing"` com funções `Test*(t *testing.T)`.' };
	}
	return undefined;
}

const IMPORT_LINE_RE = /^\s*(?:import\b|export\s+(?:type\s+)?\{|from\s+\S+\s+import\b|using\s+[\w.]+;|use\s+[\w\\]+;|#include\b|require\s*\()/;

/** Extrai as linhas de importação do início do arquivo fonte para evitar que a IA invente caminhos. */
export function extractSourceHeader(lines: string[], beforeLine: number, maxChars = 2500): string {
	const collected: string[] = [];
	let total = 0;
	for (let i = 0; i < Math.min(lines.length, Math.max(0, beforeLine)); i++) {
		const line = lines[i];
		if (!IMPORT_LINE_RE.test(line)) continue;
		if (total + line.length + 1 > maxChars) break;
		collected.push(line);
		total += line.length + 1;
	}
	return collected.join("\n");
}

/** Quando o arquivo de teste existente é grande demais, mantém o topo (imports/mocks) e o final (últimos testes). */
export function compactExistingTestContent(content: string, maxChars = 12000): string {
	const trimmed = content.trimEnd();
	if (trimmed.length <= maxChars) return trimmed;
	const headSize = Math.floor(maxChars * 0.65);
	const tailSize = maxChars - headSize - 80;
	const head = trimmed.slice(0, headSize).trimEnd();
	const tail = trimmed.slice(trimmed.length - Math.max(500, tailSize)).trimStart();
	return `${head}\n\n// ... [trecho intermediário omitido por tamanho] ...\n\n${tail}`;
}

export interface TestCommand {
	cmd: string;
	args: string[];
}

/** Monta o comando de execução isolada para o arquivo de teste (sem shell). */
export function buildTestCommand(frameworkName: string, relTestPath: string, isWindows = false): TestCommand | undefined {
	const norm = relTestPath.replace(/\\/g, "/");
	const npx = isWindows ? "npx.cmd" : "npx";
	switch (frameworkName) {
		case "Vitest":
			return { cmd: npx, args: ["vitest", "run", norm] };
		case "Jest":
			return { cmd: npx, args: ["jest", norm] };
		case "Mocha":
			return { cmd: npx, args: ["mocha", norm] };
		case "node:test":
			return { cmd: "node", args: ["--test", norm] };
		case "pytest":
			return { cmd: "pytest", args: [norm] };
		case "PHPUnit":
			return { cmd: isWindows ? "vendor\\bin\\phpunit.bat" : "vendor/bin/phpunit", args: [norm] };
		case "Pest":
			return { cmd: isWindows ? "vendor\\bin\\pest.bat" : "vendor/bin/pest", args: [norm] };
		case "go test": {
			const slash = norm.lastIndexOf("/");
			const pkg = slash >= 0 ? `./${norm.slice(0, slash)}` : ".";
			return { cmd: "go", args: ["test", pkg] };
		}
		default:
			return undefined;
	}
}

export function buildTestFixPrompt(relTestPath: string, languageId: string, currentTestCode: string, errorOutput: string): string {
	return [
		`O arquivo de testes \`${relTestPath}\` falhou ao ser executado.`,
		"Corrija o arquivo de testes abaixo mantendo os testes existentes válidos, sem duplicar imports nem inventar caminhos de módulos.",
		"Devolva SOMENTE o arquivo de testes COMPLETO e corrigido dentro de um único bloco de código.",
		"",
		"Erro da execução:",
		"```text",
		errorOutput.trim().slice(-4000),
		"```",
		"",
		`Arquivo atual (\`${relTestPath}\`):`,
		`\`\`\`${languageId}`,
		currentTestCode.trimEnd(),
		"```",
	].join("\n");
}
