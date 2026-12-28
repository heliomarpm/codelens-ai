// Helpers puros para ações de diagnóstico (explicar / corrigir erro), sem dependência do VS Code.

export interface DiagnosticInfo {
	severity: "error" | "warning" | "info" | "hint";
	line: number; // 1-indexed para exibição
	message: string;
	code?: string;
	source?: string;
}

/**
 * Formata as metainformações de um diagnóstico em uma única string legível,
 * combinando gravidade, origem e código separados por um caractere de ponto central (·).
 *
 * @param info - O objeto contendo as informações de diagnóstico a serem formatadas.
 * @returns Uma string formatada contendo a gravidade em letras maiúsculas,
 *          seguida opcionalmente pela fonte e pelo código entre colchetes.
 *
 * @example
 * ```typescript
 * const info: DiagnosticInfo = {
 *   severity: "error",
 *   source: "TypeScript",
 *   code: "TS2322"
 * };
 *
 * formatMeta(info); // Retorna: "ERROR · TypeScript · [TS2322]"
 * ```
 */
function formatMeta(info: DiagnosticInfo): string {
	const parts: string[] = [info.severity.toUpperCase()];
	if (info.source) parts.push(info.source);
	if (info.code) parts.push(`[${info.code}]`);
	return parts.join(" · ");
}

/**
 * Constrói um prompt estruturado para explicar um diagnóstico de erro de compilação ou análise estática.
 * O texto gerado solicita uma explicação objetiva do problema e instruções de correção,
 * incluindo metadados do erro e um recorte do código-fonte.
 *
 * @param {DiagnosticInfo} info - Os detalhes do diagnóstico, incluindo linha, mensagem e metadados adicionais.
 * @param {string} snippet    - O trecho do código-fonte relevante ao erro.
 * @param {string} languageId - O identificador da linguagem de programação (ex: "typescript", "python").
 * @param {string} file       - O nome ou caminho do arquivo onde o erro ocurrió.
 *
 * @returns {string} O prompt formatado pronto para ser enviado a um modelo de IA ou logado.
 *
 * @example
 * ```ts
 * const prompt = buildDiagnosticExplainPrompt(
 *   { line: 10, message: "Variável não definida", code: "TS2304" },
 *   "const x = undefinedVar;",
 *   "typescript",
 *   "src/main.ts"
 * );
 *
 * console.log(prompt);
 * // Output:
 * // Explique de forma objetiva o problema abaixo (typescript, arquivo src/main.ts, linha 10) e como corrigi-lo:
 * //
 * // Diagnóstico: ...
 * //
 * // ```typescript
 * // const x = undefinedVar;
 * // ```
 * ```
 */
export function buildDiagnosticExplainPrompt(info: DiagnosticInfo, snippet: string, languageId: string, file: string): string {
	return [
		`Explique de forma objetiva o problema abaixo (${languageId}, arquivo ${file}, linha ${info.line}) e como corrigi-lo:`,
		"",
		`Diagnóstico: ${formatMeta(info)} — ${info.message}`,
		"",
		`\`\`\`${languageId}`,
		snippet,
		"```",
	].join("\n");
}

/**
 * Gera um prompt estruturado para instruir um assistente de IA a corrigir um
 * diagnóstico específico de código.
 *
 * O texto resultante inclui instruções contextuais, detalhes do erro
 * (metadados e mensagem) e um trecho do código formatado com o identificador
 * de linguagem, pronto para ser enviado a um modelo de linguagem.
 *
 * @param info - Objeto contendo as informações do diagnóstico, como linha,
 *               metadados e a mensagem de erro existente.
 * @param snippet - Fragmento de código onde o problema foi identificado.
 * @param languageId - Identificador da linguagem de programação (ex: "typescript").
 * @param file - Caminho ou nome do arquivo onde o diagnóstico foi encontrado.
 * @returns O prompt completo formatado em Markdown, contendo as instruções
 *          e o código de exemplo.
 * @example
 * // Exemplo de uso:
 * const prompt = buildDiagnosticFixPrompt(
 *   { line: 15, message: "Variável não definida", meta: "TS2304" },
 *   "let x = undefined;",
 *   "typescript",
 *   "src/index.ts"
 * );
 */
export function buildDiagnosticFixPrompt(info: DiagnosticInfo, snippet: string, languageId: string, file: string): string {
	return [
		`Corrija o problema indicado pelo diagnóstico abaixo (${languageId}, arquivo ${file}, linha ${info.line}), mantendo o comportamento e a assinatura do restante do trecho.`,
		"",
		`Diagnóstico: ${formatMeta(info)} — ${info.message}`,
		"",
		`\`\`\`${languageId}`,
		snippet,
		"```",
	].join("\n");
}
