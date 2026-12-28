import * as vscode from "vscode";
import { activeActions, currentProvider, SECTION } from "./core/config";
import { DiagnosticCodeActionProvider, runDiagnosticAction } from "./core/diagnostics";
import { CodeLensAiProvider } from "./core/provider";
import { initRuntime, log } from "./core/runtime";
import type { Job } from "./core/types";
import { chatHandler, runDirect, runViaChat, selectCopilotModel, sendPlainChat } from "./execution/copilot";
import { ProposalProvider } from "./execution/editor";
import { ExplanationProvider } from "./execution/explanation";
import { clearApiKey, runApi, selectApiModel, selectProvider, setApiKey, updateStatusBar } from "./execution/providers-ui";
import { applyPlan, discardPlan, PlanLensProvider, splitCommits } from "./git/commit-plan";
import { cancelCommit, editCommitInstructions, generateCommitMessage, restoreCommitMessage, setBusyContext } from "./git/commit-service";
import { generatePrDescription } from "./git/pr-service";
import { renderPromptTemplate, resolveActionVia, splitLines } from "./utils/prompt";
import { declarationTop, dedent, identOf, signatureLine } from "./utils/text";

let hasChatParticipant = false;

/**
 * Orquestra a execução de uma tarefa, roteando para o provedor apropriado com base na ação e no contexto.
 *
 * Esta função determina como e onde executar a tarefa:
 * - Se o provedor da API não for o Copilot, executa via `runApi`.
 * - Se a ação for um chat e o provedor for o Copilot, envia uma mensagem de chat simples.
 * - Casos padrão: executa via chat (se disponível) ou diretamente.
 *
 * @param job - A tarefa a ser processada, contendo a declaração da ação e o contexto necessário.
 * @returns Promise que resolve quando a tarefa for concluída com sucesso.
 *
 * @example
 * ```ts
 * const job: Job = {
 *   action: { type: "refactor", prompt: "Otimize este código" },
 *   uri: document.uri,
 *   sigLine: 10,
 *   endLine: 20,
 *   name: "MeuJob",
 *   input: "dados adicionais"
 * };
 *
 * await dispatch(job);
 * ```
 */
async function dispatch(job: Job): Promise<void> {
	const { action, uri, sigLine, endLine, name, input } = job;

	// Provedor por API: não há chat, então todas as ações rodam direto.
	const chosen = currentProvider(action);
	if (chosen !== "copilot") {
		await runApi(job, chosen, dispatch);
		return;
	}

	if (action.type === "chat") {
		// Ação só de conversa: envia o prompt ao chat sem aplicar nada.
		const doc = await vscode.workspace.openTextDocument(uri);
		const lines = splitLines(doc.getText());
		const top = declarationTop(lines, sigLine);
		const code = dedent(lines.slice(top, endLine + 1).join("\n"));
		const prompt = renderPromptTemplate(action.prompt, {
			code,
			language: doc.languageId,
			file: vscode.workspace.asRelativePath(uri),
			name,
			input,
		});
		await sendPlainChat(prompt);
		return;
	}

	if (resolveActionVia(action) === "chat" && hasChatParticipant) await runViaChat(job, dispatch);
	else await runDirect(job, dispatch);
}

/**
 * Executa uma ação de IA associada a um CodeLens, solicitando entrada opcional do usuário
 * e despachando a operação para o backend.
 *
 * @param uri - URI do arquivo de origem para o qual a ação será aplicada.
 * @param sigLine - Linha inicial da assinatura ou bloco de código alvo.
 * @param endLine - Linha final da assinatura ou bloco de código alvo.
 * @param name - Nome do elemento de código (ex.: nome da função ou classe) para exibição no prompt.
 * @param actionId - Identificador único da ação a ser executada.
 * @returns Uma Promise que resolve quando a ação é processada ou cancelada.
 * @throws - Não lança exceções de forma explícita; erros são tratados internamente
 *          exibindo mensagens de aviso ou logando falhas.
 *
 * @example
 * ```typescript
 * // Executa a ação de renomear um método
 * await run(
 *   vscode.Uri.parse("file:///path/to/file.ts"),
 *   10, // Linha inicial
 *   15, // Linha final
 *   "minhaFuncao", // Nome da função
 *   "rename_action" // ID da ação
 * );
 * ```
 */
async function run(uri: vscode.Uri, sigLine: number, endLine: number, name: string, actionId: string): Promise<void> {
	const action = activeActions().find((a) => a.id === actionId);
	if (!action) {
		vscode.window.showWarningMessage(`CodeLens AI: ação "${actionId}" não encontrada.`);
		return;
	}
	let input: string | undefined;
	if (action.prompt.includes("{{input}}")) {
		input = await vscode.window.showInputBox({
			prompt: `${action.title}: o que você quer fazer em ${name}?`,
			placeHolder: "Ex.: extraia a validação para um método privado",
			ignoreFocusOut: true,
		});
		if (!input?.trim()) return;
	}
	await dispatch({ uri, sigLine, endLine, name, action, input, at: Date.now() });
}

/**
 * Exibe uma lista de ações adicionais disponíveis e permite ao usuário selecionar uma para execução.
 *
 * @param uri - O URI do arquivo de origem de onde a ação será executada.
 * @param sigLine - O número da linha de início da assinatura ou seleção.
 * @param endLine - O número da linha de fim da assinatura ou seleção.
 * @param name - O nome do item ou contexto, usado para personalizar o placeholder da seleção.
 * @returns Uma Promise que resolve quando a seleção e a execução (se aplicável) forem concluída.
 */
async function more(uri: vscode.Uri, sigLine: number, endLine: number, name: string): Promise<void> {
	const extra = activeActions().filter((a) => a.more);
	const choice = await vscode.window.showQuickPick(
		extra.map((a) => ({ label: a.title, id: a.id })),
		{ placeHolder: `Mais ações para ${name}` }
	);
	if (choice) await run(uri, sigLine, endLine, name, choice.id);
}

/**
 * Identifica o símbolo de documento sob o cursor ativo e inicia uma ação de AI contextual.
 *
 * Este comando percorre a árvore de nós de símbolos do documento para localizar o nó mais
 * profundo que contém a posição ativa do cursor. Uma vez encontrado, apresenta uma lista
 * de ações disponíveis ao usuário e executa a seleção indicada, passando o nome e a
 * assinatura do símbolo para o backend de processamento.
 *
 * @returns Uma Promise que resolve para `void` quando a operação é concluída ou quando
 *          nenhuma ação é possível (ex.: sem editor ativo, nenhum símbolo encontrado
 *          sob o cursor ou o usuário cancelou a seleção).
 *
 */
async function pick(): Promise<void> {
	const editor = vscode.window.activeTextEditor;
	if (!editor) return;
	const doc = editor.document;

	const symbols = await vscode.commands.executeCommand<vscode.DocumentSymbol[]>("vscode.executeDocumentSymbolProvider", doc.uri);
	if (!symbols) return;

	let found: vscode.DocumentSymbol | undefined;
	const walk = (list: vscode.DocumentSymbol[]) => {
		for (const s of list) {
			if (s.range.contains(editor.selection.active)) {
				found = s;
				walk(s.children);
			}
		}
	};
	walk(symbols);
	if (!found) {
		vscode.window.showInformationMessage("CodeLens AI: nenhum símbolo sob o cursor.");
		return;
	}
	const sym: vscode.DocumentSymbol = found;

	const choice = await vscode.window.showQuickPick(
		activeActions().map((a) => ({ label: a.title, id: a.id })),
		{ placeHolder: `Ação para ${sym.name}` }
	);
	if (!choice) return;

	const lines = splitLines(doc.getText());
	const sig = signatureLine(lines, sym.range.start.line, sym.range.end.line, sym.selectionRange.start.line, identOf(sym.name));
	await run(doc.uri, sig, sym.range.end.line, sym.name, choice.id);
}

/**
 * Seleciona o modelo ativo com base no provedor de IA atualmente configurado.
 *
 * @returns Uma Promessa que resolve com `true` se a seleção for bem-sucedida,
 *          ou `false` caso contrário.
 *
 */
async function selectModel(): Promise<boolean> {
	const chosen = currentProvider();
	if (chosen !== "copilot") return !!(await selectApiModel(chosen));
	return selectCopilotModel();
}

/**
 * Ponto de entrada principal da extensão CodeLens AI.
 *
 * Inicializa o runtime, configura o status bar, registra todos os provedores,
 * comandos e participantes de chat necessários para o funcionamento da extensão.
 * Se a API de chat do VS Code estiver disponível, registra um participante de chat
 * personalizado ("codelensAi.assistant"); caso contrário, exibe um log indicando
 * que as ações via chat serão executadas diretamente.
 *
 * @param {vscode.ExtensionContext} context - O contexto da extensão, usado para
 *   armazenar assinaturas de recursos (subscriptions) e gerenciar o ciclo de vida
 *   dos serviços registrados.
 *
 * @returns {void} - Esta função não retorna um valor explicito, pois todos os
 *   efeitos colaterais são registrados no contexto da extensão.
 *
 * @example
 * ```typescript
 * // Em extension.ts (entry point)
 * import * as vscode from 'vscode';
 * import { activate } from './extension';
 *
 * export function activateExtension(context: vscode.ExtensionContext) {
 *   activate(context);
 * }
 * ```
 */
export function activate(context: vscode.ExtensionContext): void {
	initRuntime(context);
	void setBusyContext(false);
	updateStatusBar();
	const provider = new CodeLensAiProvider();
	// void migrateOldSettings(context);

	const chatApi = (vscode as unknown as { chat?: { createChatParticipant?: typeof vscode.chat.createChatParticipant } }).chat;
	if (chatApi?.createChatParticipant) {
		hasChatParticipant = true;
		context.subscriptions.push(chatApi.createChatParticipant("codelensAi.assistant", chatHandler));
	} else {
		log('API de chat do VS Code indisponível: ações "via chat" rodam direto.');
	}

	context.subscriptions.push(
		// Seletor '*' tem pontuação menor que o de uma linguagem específica; assim os botões ficam
		// DEPOIS do contador de referências do servidor de linguagem. O filtro de linguagem é feito
		// dentro do provider (codelensAi.languages).
		vscode.languages.registerCodeLensProvider("*", provider),
		vscode.languages.registerCodeActionsProvider("*", new DiagnosticCodeActionProvider(), {
			providedCodeActionKinds: DiagnosticCodeActionProvider.providedCodeActionKinds,
		}),
		vscode.workspace.registerTextDocumentContentProvider("codelensAi", new ProposalProvider()),
		vscode.workspace.registerTextDocumentContentProvider("codelensAi-expl", new ExplanationProvider()),
		vscode.commands.registerCommand("codelensAi.run", run),
		vscode.commands.registerCommand("codelensAi.more", more),
		vscode.commands.registerCommand("codelensAi.pick", pick),
		vscode.commands.registerCommand("codelensAi.diagnostic.fix", (uri: vscode.Uri, diag: vscode.Diagnostic) => runDiagnosticAction("fix", uri, diag, dispatch)),
		vscode.commands.registerCommand("codelensAi.diagnostic.explain", (uri: vscode.Uri, diag: vscode.Diagnostic) =>
			runDiagnosticAction("explain", uri, diag, dispatch)
		),
		vscode.commands.registerCommand("codelensAi.selectModel", selectModel),
		vscode.commands.registerCommand("codelensAi.selectProvider", selectProvider),
		vscode.commands.registerCommand("codelensAi.commit.generate", (arg?: unknown) => generateCommitMessage(arg, splitCommits)),
		vscode.commands.registerCommand("codelensAi.commit.editInstructions", editCommitInstructions),
		vscode.commands.registerCommand("codelensAi.commit.cancel", cancelCommit),
		vscode.commands.registerCommand("codelensAi.commit.splitAll", splitCommits),
		vscode.commands.registerCommand("codelensAi.commit.applyPlan", applyPlan),
		vscode.commands.registerCommand("codelensAi.commit.discardPlan", discardPlan),
		vscode.commands.registerCommand("codelensAi.commit.prDescription", generatePrDescription),
		vscode.commands.registerCommand("codelensAi.commit.history", restoreCommitMessage),
		vscode.languages.registerCodeLensProvider({ scheme: "untitled", language: "markdown" }, new PlanLensProvider()),
		vscode.commands.registerCommand("codelensAi.setApiKey", () => setApiKey()),
		vscode.commands.registerCommand("codelensAi.clearApiKey", clearApiKey),
		vscode.workspace.onDidChangeConfiguration((e) => {
			if (e.affectsConfiguration(SECTION)) {
				provider.refresh();
				updateStatusBar();
			}
		})
	);
}

/**
 * Desativa a extensão e registra o evento de finalização.
 *
 * @description
 * Este método é chamado pelo editor quando a extensão é desativada.
 * Ele é responsável por limpar qualquer estado temporário,
 * desconectar serviços ou liberar recursos.
 *
 * @returns {void} Não retorna nenhum valor.
 *
 */
export function deactivate(): void {}
