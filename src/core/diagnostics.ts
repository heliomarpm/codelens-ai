import * as vscode from "vscode";
import { buildDiagnosticExplainPrompt, buildDiagnosticFixPrompt, type DiagnosticInfo } from "../utils/diagnostics";
import { cfg } from "./config";
import type { Job } from "./types";

const CONTEXT_LINES = 10;

/**
 * Converte a enumeração de severidade do VS Code para o formato interno de diagnóstico.
 *
 * Mapeia os valores de {@link vscode.DiagnosticSeverity} para strings normalizadas
 * utilizadas pelo sistema de diagnóstico interno (`DiagnosticInfo`).
 *
 * @param severity - A severidade original obtida do contexto de diagnóstico do VS Code.
 * @returns Uma string representando a severidade normalizada:
 *          - `"error"` para erros críticos.
 *          - `"warning"` para avisos.
 *          - `"info"` para informações úteis.
 *          - `"hint"` para sugestões ou dicas (padrão caso nenhuma das anteriores corresponda).
 *
 * @example
 * ```typescript
 * const mapped = mapSeverity(vscode.DiagnosticSeverity.Warning);
 * console.log(mapped); // "warning"
 * ```
 */
function mapSeverity(severity: vscode.DiagnosticSeverity): DiagnosticInfo["severity"] {
	if (severity === vscode.DiagnosticSeverity.Error) return "error";
	if (severity === vscode.DiagnosticSeverity.Warning) return "warning";
	if (severity === vscode.DiagnosticSeverity.Information) return "info";
	return "hint";
}

/**
 * Extrai e normaliza o código de diagnóstico para uma representação de string.
 *
 * Lidariza com os diferentes formatos possíveis de `code` em um `vscode.Diagnostic`,
 * incluindo strings, números e objetos que possuem uma propriedade `value`.
 *
 * @param code - O código do diagnóstico a ser extraído. Pode ser uma string, um número
 *               ou um objeto que contenha a propriedade `value`.
 * @returns Uma string representando o código normalizado, ou `undefined` se o código
 *          não for válido ou não puder ser extraído.
 *
 * @example
 * // Exemplo simples com string
 * extractDiagnosticCode("SEC0001"); // Retorna "SEC0001"
 *
 * // Exemplo com número
 * extractDiagnosticCode(404); // Retorna "404"
 *
 * // Exemplo com objeto
 * extractDiagnosticCode({ value: "CUSTOM_CODE" }); // Retorna "CUSTOM_CODE"
 */
function extractDiagnosticCode(code: vscode.Diagnostic["code"]): string | undefined {
	if (typeof code === "string" || typeof code === "number") return String(code);
	if (code && typeof code === "object" && "value" in code) return String(code.value);
	return undefined;
}

/**
 * Converte um objeto `vscode.Diagnostic` em uma estrutura `DiagnosticInfo`,
 * ajustando a linha para a indexação humana (1-based) e mapeando a severidade.
 *
 * @param diag - O diagnóstico original fornecido pela API do VS Code.
 * @returns Um objeto `DiagnosticInfo` contendo severidade mapeada, linha ajustada,
 *          mensagem, código extraído e fonte do diagnóstico.
 *
 * @example
 * ```ts
 * const vscodeDiag = {
 *   severity: vscode.DiagnosticSeverity.Error,
 *   range: { start: { line: 0, character: 0 } },
 *   message: "Erro crítico",
 *   code: 1001,
 *   source: "Exemplo"
 * };
 *
 * const info = toDiagnosticInfo(vscodeDiag);
 * // info.line será 1
 * // info.severity será o valor mapeado correspondente
 * ```
 */
export function toDiagnosticInfo(diag: vscode.Diagnostic): DiagnosticInfo {
	return {
		severity: mapSeverity(diag.severity),
		line: diag.range.start.line + 1,
		message: diag.message,
		code: extractDiagnosticCode(diag.code),
		source: diag.source,
	};
}

/**
 * Provedor de ações de código que oferece correções e explicações para diagnósticos
 * (erros e avisos) identificados no editor.
 *
 * Esta classe implementa a interface {@link vscode.CodeActionProvider} e é responsável
 * por apresentar ações de correção rápida (Quick Fix) quando diagnosticamentos são
 * detectados. As ações disponíveis incluem corrigir ou explicar o diagnóstico
 * utilizando o comando `codelensAi.diagnostic.fix` ou `codelensAi.diagnostic.explain`.
 *
 * A disponibilidade das ações é controlada pela configuração `enabled` no arquivo
 * de configurações do usuário (`settings.json`). Se desativada, nenhum código é
 * retornado, e as ações não aparecerão no editor.
 *
 * @implements {vscode.CodeActionProvider}
 */
export class DiagnosticCodeActionProvider implements vscode.CodeActionProvider {
	static readonly providedCodeActionKinds = [vscode.CodeActionKind.QuickFix];

	provideCodeActions(doc: vscode.TextDocument, _range: vscode.Range | vscode.Selection, context: vscode.CodeActionContext): vscode.CodeAction[] {
		if (!cfg().get<boolean>("enabled", true)) return [];
		const target = context.diagnostics.find(
			(d) => d.severity === vscode.DiagnosticSeverity.Error || d.severity === vscode.DiagnosticSeverity.Warning
		);
		if (!target) return [];

		const label = target.severity === vscode.DiagnosticSeverity.Error ? "erro" : "aviso";

		const fix = new vscode.CodeAction(`CodeLens AI: Corrigir ${label}`, vscode.CodeActionKind.QuickFix);
		fix.diagnostics = [target];
		fix.command = {
			title: `CodeLens AI: Corrigir ${label}`,
			command: "codelensAi.diagnostic.fix",
			arguments: [doc.uri, target],
		};

		const explain = new vscode.CodeAction(`CodeLens AI: Explicar ${label}`, vscode.CodeActionKind.QuickFix);
		explain.diagnostics = [target];
		explain.command = {
			title: `CodeLens AI: Explicar ${label}`,
			command: "codelensAi.diagnostic.explain",
			arguments: [doc.uri, target],
		};

		return [fix, explain];
	}
}

/**
 * Executa uma ação de diagnóstico sobre um problema específico no editor,
 * preparando um prompt para correção ou explicação e despachando a tarefa para execução.
 *
 * Esta função abre o documento correspondente à URI fornecida, extrai o trecho de código
 * relevante (incluindo linhas de contexto antes e depois do erro) e constrói um prompt
 * específico com base no modo solicitado. O resultado é enviado via a função de despacho
 * fornecida.
 *
 * @param mode - O tipo de ação a ser executada: "fix" para sugerir uma correção automática
 *               ou "explain" para gerar uma explicação detalhada do erro.
 * @param uri - A URI do documento de fonte onde o diagnóstico foi identificado.
 * @param diag - O objeto de diagnóstico contendo informações sobre a localização e natureza do erro.
 * @param dispatch - Uma função assíncrona responsável por despachar oJob preparado para processamento.
 *
 * @throws {unknown} Pode lançar exceções se a abertura do documento falhar ou se
 *                   ocorrer um erro ao construir o prompt.
 *
 * @example
 * ```typescript
 * import { runDiagnosticAction } from './diagnostics';
 *
 * async function handleDiagnostic(mode: "fix" | "explain", uri: vscode.Uri, diag: vscode.Diagnostic, dispatch: (job: Job) => Promise<void>) {
 *   try {
 *     await runDiagnosticAction(mode, uri, diag, dispatch);
 *   } catch (error) {
 *     console.error("Erro ao executar ação diagnóstica:", error);
 *   }
 * }
 * ```
 */
export async function runDiagnosticAction(
	mode: "fix" | "explain",
	uri: vscode.Uri,
	diag: vscode.Diagnostic,
	dispatch: (job: Job) => Promise<void>
): Promise<void> {
	const doc = await vscode.workspace.openTextDocument(uri);
	const startLine = Math.max(0, diag.range.start.line - CONTEXT_LINES);
	const endLine = Math.min(doc.lineCount - 1, diag.range.end.line + CONTEXT_LINES);
	const lines: string[] = [];
	for (let i = startLine; i <= endLine; i++) lines.push(doc.lineAt(i).text);
	const snippet = lines.join("\n");
	const file = vscode.workspace.asRelativePath(uri);
	const info = toDiagnosticInfo(diag);
	const prompt =
		mode === "fix"
			? buildDiagnosticFixPrompt(info, snippet, doc.languageId, file)
			: buildDiagnosticExplainPrompt(info, snippet, doc.languageId, file);

	await dispatch({
		uri,
		sigLine: startLine,
		endLine,
		name: `${file}:${info.line}`,
		action: {
			id: `diagnostic-${mode}`,
			title: mode === "fix" ? "Corrigir erro" : "Explicar erro",
			type: mode === "fix" ? "replace" : "chat",
			prompt,
		},
		at: Date.now(),
	});
}
