// Funções puras (sem dependência do VS Code) para localizar o símbolo, o docblock e montar edições.

export interface LineEdit {
	/** primeira linha afetada */
	start: number;
	/** última linha afetada (inclusive). end === start - 1 significa inserção pura antes de `start`. */
	end: number;
	/** texto novo, com \n como separador */
	text: string;
}

const COMMENT_START = /^(\/\/|\/\*|\*|#(?!\[)|--|<!--)/;

export function isCommentLine(trimmed: string): boolean {
	return COMMENT_START.test(trimmed);
}

export function identOf(name: string): string {
	return name.match(/[A-Za-z_$][\w$]*/)?.[0] ?? name;
}

export function indentOf(line: string | undefined): string {
	return (line ?? "").match(/^[ \t]*/)?.[0] ?? "";
}

/** Linha da assinatura: a primeira linha de código (não comentário) que contém o nome do símbolo. */
export function signatureLine(lines: string[], from: number, to: number, preferred: number, ident: string): number {
	const ok = (i: number) => i >= from && i <= to && lines[i] !== undefined && !isCommentLine(lines[i].trim()) && lines[i].includes(ident);
	if (ok(preferred)) return preferred;
	for (let i = from; i <= to; i++) if (ok(i)) return i;
	return Math.min(Math.max(preferred, from), to);
}

/** Sobe por cima de atributos/decorators ([Fact], #[Route], @Component) colados na assinatura. */
export function declarationTop(lines: string[], sig: number): number {
	let top = sig;
	while (top > 0 && /^\s*(#\[|\[[A-Za-z]|@[A-Za-z])/.test(lines[top - 1])) top--;
	return top;
}

/** Procura um docblock (/** ... *​/ ou ///) colado logo acima de `top`. */
export function findDocAbove(lines: string[], top: number): { start: number; end: number } | undefined {
	if (top <= 0) return undefined;
	const prev = lines[top - 1].trim();
	if (prev.startsWith("///")) {
		let s = top - 1;
		while (s > 0 && lines[s - 1].trim().startsWith("///")) s--;
		return { start: s, end: top - 1 };
	}
	if (prev.endsWith("*/")) {
		let s = top - 1;
		while (s >= 0 && !lines[s].includes("/*")) s--;
		if (s >= 0 && lines[s].trim().startsWith("/**")) return { start: s, end: top - 1 };
	}
	return undefined;
}

/** Python: docstring é a primeira instrução do corpo, não fica acima da assinatura. */
export function findPyDocstring(lines: string[], sig: number, endLine: number): { sigEnd: number; bodyIndent: string; doc?: { start: number; end: number } } {
	let sigEnd = sig;
	while (sigEnd < endLine && !lines[sigEnd].replace(/#.*$/, "").trimEnd().endsWith(":")) sigEnd++;

	const sigIndent = indentOf(lines[sig]);
	let k = sigEnd + 1;
	while (k <= endLine && lines[k].trim() === "") k++;
	let bodyIndent = `${sigIndent}    `;
	if (k <= endLine && indentOf(lines[k]).length > sigIndent.length) bodyIndent = indentOf(lines[k]);

	const m = k <= endLine ? lines[k].trim().match(/^[rRuUbB]?("""|''')/) : null;
	if (!m) return { sigEnd, bodyIndent };

	const q = m[1];
	const first = lines[k].trim();
	const afterOpen = first.slice(first.indexOf(q) + 3);
	if (afterOpen.includes(q)) return { sigEnd, bodyIndent, doc: { start: k, end: k } };
	let e = k + 1;
	while (e <= endLine && !lines[e].includes(q)) e++;
	return { sigEnd, bodyIndent, doc: { start: k, end: Math.min(e, endLine) } };
}

interface CodeFenceSpan {
	contentStart: number;
	contentEnd: number;
	blockStart: number;
	blockEnd: number;
}

/**
 * Localiza o primeiro bloco de código fenced (3+ crases), exigindo que o fechamento esteja
 * em sua própria linha — evitando corte prematuro em crases internas como ` * ```ts` dentro de `@example`.
 */
function findCodeFence(text: string): CodeFenceSpan | undefined {
	const openRe = /^[ \t]*(`{3,})[\w+#.-]*[ \t]*(?:\n|$)/gm;
	const open = openRe.exec(text);
	if (!open) return undefined;

	const fenceLen = open[1].length;
	const contentStart = open.index + open[0].length;
	const closeRe = new RegExp(`^[ \\t]*\`{${fenceLen},}[ \\t]*(?:\\n|$)`, "gm");
	closeRe.lastIndex = contentStart;
	const close = closeRe.exec(text);
	if (close) {
		return {
			blockStart: open.index,
			contentStart,
			contentEnd: close.index,
			blockEnd: close.index + close[0].length,
		};
	}
	return {
		blockStart: open.index,
		contentStart,
		contentEnd: text.length,
		blockEnd: text.length,
	};
}

export function extractCode(response: string): string {
	const text = response.replace(/\r\n/g, "\n");
	const fence = findCodeFence(text);
	const code = fence ? text.slice(fence.contentStart, fence.contentEnd) : text;
	return code.replace(/\s+$/, "");
}

export function dedent(text: string): string {
	const ls = text.split("\n");
	const sizes = ls.filter((l) => l.trim()).map((l) => indentOf(l).length);
	const min = sizes.length ? Math.min(...sizes) : 0;
	return ls.map((l) => l.slice(min)).join("\n");
}

export function indentBlock(text: string, prefix: string): string {
	return text
		.split("\n")
		.map((l) => (l.trim() ? prefix + l : l))
		.join("\n");
}

export function buildReplaceEdit(lines: string[], top: number, endLine: number, newCode: string): LineEdit {
	return { start: top, end: endLine, text: indentBlock(dedent(newCode), indentOf(lines[top])) };
}

export function buildDocEdit(lines: string[], sig: number, top: number, endLine: number, languageId: string, docText: string): LineEdit {
	if (languageId === "python") {
		const py = findPyDocstring(lines, sig, endLine);
		const text = indentBlock(dedent(docText), py.bodyIndent);
		return py.doc ? { start: py.doc.start, end: py.doc.end, text } : { start: py.sigEnd + 1, end: py.sigEnd, text };
	}
	const text = indentBlock(dedent(docText), indentOf(lines[top]));
	const d = findDocAbove(lines, top);
	return d ? { start: d.start, end: d.end, text } : { start: top, end: top - 1, text };
}

export function applyLineEdit(lines: string[], e: LineEdit): string[] {
	return [...lines.slice(0, e.start), ...e.text.split("\n"), ...lines.slice(e.end + 1)];
}

/** Separa a resposta do chat em código (primeiro bloco) e explicação (o resto). */
export function splitAnswer(response: string): { code: string; explanation: string } {
	const text = response.replace(/\r\n/g, "\n");
	const fence = findCodeFence(text);
	if (!fence) return { code: "", explanation: text.trim() };
	return {
		code: text.slice(fence.contentStart, fence.contentEnd).replace(/\s+$/, ""),
		explanation: (text.slice(0, fence.blockStart) + text.slice(fence.blockEnd)).trim(),
	};
}

const TEST_ATTR = /^\s*(\[(Fact|Theory|Test|TestMethod|DataTestMethod|TestCase|TestFixture|TestClass)\b|#\[(Test|DataProvider)\b|@(Test|ParameterizedTest|pytest\.))/;
const TEST_NAME = /^test(?:[_A-Z0-9]|$)|^Test[A-Z_]|(?:Tests?|Spec)$/;

/** Heurística: o símbolo é um teste (ou classe de testes)? Usa atributos/anotações e o nome. */
export function isTestSymbol(lines: string[], top: number, sig: number, ident: string): boolean {
	if (TEST_NAME.test(ident)) return true;
	for (let i = top; i < sig; i++) if (TEST_ATTR.test(lines[i] ?? "")) return true;
	const doc = findDocAbove(lines, top);
	if (doc) {
		for (let i = doc.start; i <= doc.end; i++) if (/@test\b/.test(lines[i])) return true;
	}
	return false;
}

/**
 * `const f = () => {}` / `foo: function () {}` / `foo: (x) => {}` são funções; `const To = {` é um objeto-contêiner.
 * Vence o primeiro marcador encontrado a partir da assinatura: `=>`/`function` (função) ou `{` (objeto).
 */
export function isFunctionLikeDecl(lines: string[], sig: number, endLine: number): boolean {
	for (let i = sig; i <= Math.min(endLine, sig + 6); i++) {
		const code = (lines[i] ?? "").replace(/\/\/.*$/, "");
		const m = /=>|\bfunction\b|\{/.exec(code);
		if (m) return m[0] !== "{";
	}
	return false;
}
