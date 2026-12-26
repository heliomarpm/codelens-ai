import * as vscode from "vscode";
import { cfg } from "../core/config";
import type { ActionType, ApiKind, Job, Outcome, Prepared } from "../core/types";
import { renderPromptTemplate, splitLines } from "../utils/prompt";
import { applyLineEdit, buildDocEdit, buildReplaceEdit, declarationTop, dedent, type LineEdit } from "../utils/text";

const proposals = new Map<string, string>();

export class ProposalProvider implements vscode.TextDocumentContentProvider {
	provideTextDocumentContent(uri: vscode.Uri): string {
		return proposals.get(uri.toString()) ?? "";
	}
}

export async function applyEdit(doc: vscode.TextDocument, e: LineEdit): Promise<boolean> {
	const eol = doc.eol === vscode.EndOfLine.CRLF ? "\r\n" : "\n";
	const textLines = e.text.split("\n");
	const last = doc.lineCount - 1;
	let range: vscode.Range;
	let text: string;
	if (e.end < e.start) {
		range = new vscode.Range(e.start, 0, e.start, 0);
		text = textLines.join(eol) + eol;
	} else if (e.end >= last) {
		range = new vscode.Range(e.start, 0, last, doc.lineAt(last).text.length);
		text = textLines.join(eol);
	} else {
		range = new vscode.Range(e.start, 0, e.end + 1, 0);
		text = textLines.join(eol) + eol;
	}
	const we = new vscode.WorkspaceEdit();
	we.replace(doc.uri, range, text);
	return vscode.workspace.applyEdit(we);
}

export async function prepare(job: Job, opts: { api?: boolean } = {}): Promise<Prepared | undefined> {
	const doc = await vscode.workspace.openTextDocument(job.uri);
	await vscode.window.showTextDocument(doc, { preview: false, preserveFocus: true });
	const lines = splitLines(doc.getText());
	const top = declarationTop(lines, job.sigLine);
	const code = dedent(lines.slice(top, job.endLine + 1).join("\n"));

	let type: ApiKind;
	let template = job.action.prompt;
	if (opts.api) {
		// Sem chat: ações do tipo "chat" viram explicação; Testes usa apiType/apiPrompt.
		template = job.action.apiPrompt ?? job.action.prompt;
		const t = job.action.type ?? "replace";
		type = job.action.apiType ?? (t === "chat" ? "explain" : t);
	} else {
		const t = (job.action.type ?? "replace") as ActionType;
		if (t === "chat") return undefined;
		type = t;
	}

	const basePrompt = renderPromptTemplate(template, {
		code,
		language: doc.languageId,
		file: vscode.workspace.asRelativePath(job.uri),
		name: job.name,
		input: job.input,
	});
	return { job, doc, lines, top, version: doc.version, basePrompt, type };
}

/** Coloca o resultado no código (ou em um novo editor, no caso de testes). */
export async function deliver(p: Prepared, result: string): Promise<Outcome> {
	const { doc, lines, job } = p;

	if (p.type === "newFile") {
		const t = await vscode.workspace.openTextDocument({ language: doc.languageId, content: result });
		await vscode.window.showTextDocument(t, vscode.ViewColumn.Beside);
		return "opened";
	}

	const edit = p.type === "doc" ? buildDocEdit(lines, job.sigLine, p.top, job.endLine, doc.languageId, result) : buildReplaceEdit(lines, p.top, job.endLine, result);

	const apply = async (): Promise<Outcome> => {
		if (doc.version !== p.version) {
			vscode.window.showWarningMessage("CodeLens AI: o arquivo mudou durante a geração. Nada foi aplicado.");
			return "stale";
		}
		await applyEdit(doc, edit);
		vscode.window.setStatusBarMessage(`CodeLens AI: "${job.action.title}" aplicado em ${job.name}${p.source ? ` · ${p.source}` : ""} (Ctrl+Z desfaz).`, 6000);
		return "applied";
	};

	if (cfg().get<string>("applyMode", "apply") === "diff") {
		const proposed = vscode.Uri.from({ scheme: "codelens-ai", path: job.uri.path, query: String(Date.now()) });
		proposals.set(proposed.toString(), applyLineEdit(lines, edit).join("\n"));
		await vscode.commands.executeCommand("vscode.diff", job.uri, proposed, `CodeLens AI · ${job.action.title} · ${job.name}`);
		const choice = await vscode.window.showInformationMessage(`Aplicar "${job.action.title}" em ${job.name}?`, "Aplicar", "Descartar");
		proposals.delete(proposed.toString());
		return choice === "Aplicar" ? apply() : "discarded";
	}
	return apply();
}
