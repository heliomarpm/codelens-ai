import * as vscode from "vscode";
import { activeActions, currentProvider, migrateOldSettings, SECTION } from "./core/config";
import { CodeLensAiProvider } from "./core/provider";
import { initRuntime, log } from "./core/runtime";
import type { Job } from "./core/types";
import { chatHandler, runDirect, runViaChat, selectCopilotModel, sendPlainChat } from "./execution/copilot";
import { ProposalProvider } from "./execution/editor";
import { ExplanationProvider } from "./execution/explanation";
import { clearApiKey, runApi, selectApiModel, selectProvider, setApiKey, updateStatusBar } from "./execution/providers-ui";
import { applyPlan, discardPlan, PlanLensProvider, splitCommits } from "./git/commit-plan";
import { cancelCommit, editCommitInstructions, generateCommitMessage, setBusyContext } from "./git/commit-service";
import { generatePrDescription } from "./git/pr-service";
import { renderPromptTemplate, resolveActionVia, splitLines } from "./utils/prompt";
import { declarationTop, dedent, identOf, signatureLine } from "./utils/text";

let hasChatParticipant = false;

/** Escolhe o caminho da ação (API, chat do Copilot ou direto). Também usado para repetir a ação depois de configurar o provedor. */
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

async function more(uri: vscode.Uri, sigLine: number, endLine: number, name: string): Promise<void> {
	const extra = activeActions().filter((a) => a.more);
	const choice = await vscode.window.showQuickPick(
		extra.map((a) => ({ label: a.title, id: a.id })),
		{ placeHolder: `Mais ações para ${name}` }
	);
	if (choice) await run(uri, sigLine, endLine, name, choice.id);
}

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

async function selectModel(): Promise<boolean> {
	const chosen = currentProvider();
	if (chosen !== "copilot") return !!(await selectApiModel(chosen));
	return selectCopilotModel();
}

export function activate(context: vscode.ExtensionContext): void {
	initRuntime(context);
	void setBusyContext(false);
	updateStatusBar();
	const provider = new CodeLensAiProvider();
	void migrateOldSettings(context);

	const chatApi = (vscode as unknown as { chat?: { createChatParticipant?: typeof vscode.chat.createChatParticipant } }).chat;
	if (chatApi?.createChatParticipant) {
		hasChatParticipant = true;
		context.subscriptions.push(chatApi.createChatParticipant("codelens-ai.assistant", chatHandler));
	} else {
		log('API de chat do VS Code indisponível: ações "via chat" rodam direto.');
	}

	context.subscriptions.push(
		// Seletor '*' tem pontuação menor que o de uma linguagem específica; assim os botões ficam
		// DEPOIS do contador de referências do servidor de linguagem. O filtro de linguagem é feito
		// dentro do provider (codelens-ai.languages).
		vscode.languages.registerCodeLensProvider("*", provider),
		vscode.workspace.registerTextDocumentContentProvider("codelens-ai", new ProposalProvider()),
		vscode.workspace.registerTextDocumentContentProvider("codelens-ai-expl", new ExplanationProvider()),
		vscode.commands.registerCommand("codelens-ai.run", run),
		vscode.commands.registerCommand("codelens-ai.more", more),
		vscode.commands.registerCommand("codelens-ai.pick", pick),
		vscode.commands.registerCommand("codelens-ai.selectModel", selectModel),
		vscode.commands.registerCommand("codelens-ai.selectProvider", selectProvider),
		vscode.commands.registerCommand("codelens-ai.commit.generate", (arg?: unknown) => generateCommitMessage(arg, splitCommits)),
		vscode.commands.registerCommand("codelens-ai.commit.editInstructions", editCommitInstructions),
		vscode.commands.registerCommand("codelens-ai.commit.cancel", cancelCommit),
		vscode.commands.registerCommand("codelens-ai.commit.splitAll", splitCommits),
		vscode.commands.registerCommand("codelens-ai.commit.applyPlan", applyPlan),
		vscode.commands.registerCommand("codelens-ai.commit.discardPlan", discardPlan),
		vscode.commands.registerCommand("codelens-ai.commit.prDescription", generatePrDescription),
		vscode.languages.registerCodeLensProvider({ scheme: "untitled", language: "markdown" }, new PlanLensProvider()),
		vscode.commands.registerCommand("codelens-ai.setApiKey", () => setApiKey()),
		vscode.commands.registerCommand("codelens-ai.clearApiKey", clearApiKey),
		vscode.workspace.onDidChangeConfiguration((e) => {
			if (e.affectsConfiguration(SECTION)) {
				provider.refresh();
				updateStatusBar();
			}
		})
	);
}

export function deactivate(): void {}
