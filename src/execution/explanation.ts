import * as vscode from "vscode";
import { cfg } from "../core/config";
import { getRuntime } from "../core/runtime";
import type { Job } from "../core/types";

let explMarkdown = "";
const explChanged = new vscode.EventEmitter<vscode.Uri>();
export const EXPL_URI = vscode.Uri.from({ scheme: "codelens-ai-expl", path: "/Explicacao-CodeLens-AI.md" });

export class ExplanationProvider implements vscode.TextDocumentContentProvider {
	readonly onDidChange = explChanged.event;
	provideTextDocumentContent(): string {
		return explMarkdown;
	}
}

export async function openExplanation(): Promise<void> {
	if (cfg().get<string>("explanationTarget", "output") === "markdown") {
		try {
			await vscode.commands.executeCommand("markdown.showPreviewToSide", EXPL_URI);
		} catch {
			const d = await vscode.workspace.openTextDocument(EXPL_URI);
			await vscode.window.showTextDocument(d, { viewColumn: vscode.ViewColumn.Beside, preserveFocus: true });
		}
		return;
	}
	getRuntime().expl.show(true);
}

export function showExplanation(job: Job, label: string, text: string, force = false): void {
	let target = cfg().get<string>("explanationTarget", "output");
	if (target === "off" && force) target = "output";
	if (target === "off" || !text.trim()) return;

	const header = `${job.action.title} · ${job.name} · ${label}`;
	if (target === "markdown") {
		explMarkdown = `# ${header}\n\n${text.trim()}\n`;
		explChanged.fire(EXPL_URI);
	} else {
		const { expl } = getRuntime();
		expl.appendLine(`── ${new Date().toLocaleTimeString()} · ${header} ──`);
		expl.appendLine(text.trim());
		expl.appendLine("");
	}
	if (force || cfg().get<boolean>("explanationAutoOpen", false)) {
		void openExplanation();
		return;
	}
	void vscode.window.showInformationMessage(`${job.action.title}: explicação disponível.`, "Ver explicação").then((c) => {
		if (c) void openExplanation();
	});
}
