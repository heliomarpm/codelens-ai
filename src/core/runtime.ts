import * as vscode from "vscode";

interface RuntimeState {
	state: vscode.Memento;
	secrets: vscode.SecretStorage;
	out: vscode.OutputChannel;
	expl: vscode.OutputChannel;
	statusItem: vscode.StatusBarItem;
}

let runtime: RuntimeState | undefined;

export function initRuntime(context: vscode.ExtensionContext): RuntimeState {
	const expl = vscode.window.createOutputChannel("CodeLens AI · Explicações");
	const statusItem = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Right, 90);
	statusItem.command = "codelens-ai.selectProvider";
	const out = vscode.window.createOutputChannel("CodeLens AI");
	context.subscriptions.push(expl, statusItem, out);
	runtime = { state: context.globalState, secrets: context.secrets, out, expl, statusItem };
	return runtime;
}

export function getRuntime(): RuntimeState {
	if (!runtime) throw new Error("CodeLens AI runtime ainda não foi inicializado.");
	return runtime;
}

export const log = (message: string) => {
	getRuntime().out.appendLine(`[${new Date().toISOString()}] ${message}`);
};

export function describe(err: unknown): string {
	if (err instanceof vscode.LanguageModelError) return `[${err.code}] ${err.message}`;
	return err instanceof Error ? err.message : String(err);
}

// Alguns forks (ex.: sem Copilot) não expõem vscode.lm / vscode.chat: nunca assumir que existem.
export const lmAvailable = () => typeof (vscode as unknown as { lm?: { selectChatModels?: unknown } }).lm?.selectChatModels === "function";
