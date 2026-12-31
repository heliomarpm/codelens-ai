import * as vscode from "vscode";
import { cfg } from "../core/config";
import type { ActionType, ApiKind, Job, Outcome, Prepared } from "../core/types";
import { renderPromptTemplate, splitLines } from "../utils/prompt";
import { compactExistingTestContent, defaultTestFilePath, detectTestFramework, extractSourceHeader, resolveTestFileCandidates, type TestFrameworkInfo } from "../utils/test-file";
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

const MAX_EXISTING_TEST_CHARS = 12000;
const MANIFEST_FILES = ["package.json", "composer.json", "pyproject.toml", "go.mod"];

async function detectWorkspaceTestFramework(folder: vscode.WorkspaceFolder): Promise<TestFrameworkInfo | undefined> {
	for (const manifest of MANIFEST_FILES) {
		try {
			const bytes = await vscode.workspace.fs.readFile(vscode.Uri.joinPath(folder.uri, manifest));
			const info = detectTestFramework(manifest, new TextDecoder().decode(bytes));
			if (info) return info;
		} catch {
			/* manifesto opcional */
		}
	}
	return undefined;
}

async function findExistingTestFile(folder: vscode.WorkspaceFolder, candidates: string[]): Promise<vscode.Uri | undefined> {
	for (const rel of candidates) {
		const uri = vscode.Uri.joinPath(folder.uri, ...rel.split("/"));
		try {
			await vscode.workspace.fs.stat(uri);
			return uri;
		} catch {
			/* tenta o próximo candidato */
		}
	}
	return undefined;
}

async function resolveExistingTestForDoc(doc: vscode.TextDocument, jobUri: vscode.Uri): Promise<vscode.Uri | undefined> {
	const folder = vscode.workspace.getWorkspaceFolder?.(jobUri) ?? vscode.workspace.workspaceFolders?.[0];
	if (!folder) return undefined;
	const relSource = vscode.workspace.asRelativePath(jobUri, false);
	const candidates = resolveTestFileCandidates(relSource, doc.languageId);
	return findExistingTestFile(folder, candidates);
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

	let basePrompt = renderPromptTemplate(template, {
		code,
		language: doc.languageId,
		file: vscode.workspace.asRelativePath(job.uri),
		name: job.name,
		input: job.input,
	});

	let existingTestUri: vscode.Uri | undefined;
	let testFramework: string | undefined;
	let targetTestRel: string | undefined;
	if (type === "newFile") {
		const folder = vscode.workspace.getWorkspaceFolder?.(job.uri) ?? vscode.workspace.workspaceFolders?.[0];
		const relSource = vscode.workspace.asRelativePath(job.uri, false);
		const extraSections: string[] = [];

		if (folder) {
			const framework = await detectWorkspaceTestFramework(folder);
			if (framework) {
				testFramework = framework.name;
				extraSections.push(`FRAMEWORK DE TESTES DETECTADO: ${framework.name}. ${framework.hint}`);
			}
		}

		const sourceHeader = extractSourceHeader(lines, top);
		if (sourceHeader) {
			extraSections.push(
				["IMPORTS REAIS DO ARQUIVO FONTE (não invente outros caminhos de módulos):", `\`\`\`${doc.languageId}`, sourceHeader, "```"].join("\n")
			);
		}

		existingTestUri = await resolveExistingTestForDoc(doc, job.uri);
		if (existingTestUri) {
			const existingDoc = await vscode.workspace.openTextDocument(existingTestUri);
			const existingContent = compactExistingTestContent(existingDoc.getText(), MAX_EXISTING_TEST_CHARS);
			const relTest = vscode.workspace.asRelativePath(existingTestUri, false);
			targetTestRel = relTest;
			extraSections.push(
				[
					`ARQUIVO DE TESTES EXISTENTE (\`${relTest}\`):`,
					"Atualize este arquivo adicionando os novos testes mantendo todos os imports, mocks e testes existentes.",
					"NÃO duplique imports, NÃO altere testes existentes, NÃO coloque `import` no meio do arquivo e NÃO invente caminhos de módulos.",
					"Devolva o arquivo de testes COMPLETO e válido.",
					"",
					`\`\`\`${existingDoc.languageId}`,
					existingContent,
					"```",
				].join("\n")
			);
		} else {
			targetTestRel = defaultTestFilePath(relSource, doc.languageId);
			extraSections.push(
				"REGRAS: use apenas imports reais do arquivo fonte e do framework detectado, não invente mocks nem caminhos de módulos e devolva o arquivo de testes COMPLETO e válido."
			);
		}

		if (extraSections.length) {
			basePrompt += `\n\n${extraSections.join("\n\n")}`;
		}
	}

	return { job, doc, lines, top, version: doc.version, basePrompt, type, existingTestUri, testFramework, targetTestRel };
}

async function deliverTestFile(doc: vscode.TextDocument, job: Job, result: string, source?: string, knownExistingUri?: vscode.Uri): Promise<Outcome> {
	const folder = vscode.workspace.getWorkspaceFolder?.(job.uri) ?? vscode.workspace.workspaceFolders?.[0];
	if (!folder) {
		const t = await vscode.workspace.openTextDocument({ language: doc.languageId, content: result });
		await vscode.window.showTextDocument(t, vscode.ViewColumn.Beside);
		return "opened";
	}

	const relSource = vscode.workspace.asRelativePath(job.uri, false);
	const existingUri = knownExistingUri ?? (await resolveExistingTestForDoc(doc, job.uri));

	if (existingUri) {
		const existingDoc = await vscode.workspace.openTextDocument(existingUri);
		const eol = existingDoc.eol === vscode.EndOfLine.CRLF ? "\r\n" : "\n";
		const updated = `${result.replace(/\r?\n/g, eol).trimEnd()}${eol}`;

		const applyReplace = async (): Promise<Outcome> => {
			const we = new vscode.WorkspaceEdit();
			const lastLine = Math.max(0, existingDoc.lineCount - 1);
			const endPos = existingDoc.lineCount > 0 ? new vscode.Position(lastLine, existingDoc.lineAt(lastLine).text.length) : new vscode.Position(0, 0);
			we.replace(existingUri, new vscode.Range(0, 0, endPos.line, endPos.character), updated);
			await vscode.workspace.applyEdit(we);
			await vscode.window.showTextDocument(existingDoc, vscode.ViewColumn.Beside);
			vscode.window.setStatusBarMessage(
				`CodeLens IA: testes atualizados em ${vscode.workspace.asRelativePath(existingUri)}${source ? ` · ${source}` : ""} (Ctrl+Z desfaz).`,
				6000
			);
			return "applied";
		};

		if (cfg().get<string>("applyMode", "apply") === "diff") {
			const proposed = vscode.Uri.from({ scheme: "codelensAi", path: existingUri.path, query: String(Date.now()) });
			proposals.set(proposed.toString(), updated);
			await vscode.commands.executeCommand("vscode.diff", existingUri, proposed, `CodeLens IA · Testes · ${job.name}`);
			const choice = await vscode.window.showInformationMessage(
				`Atualizar o arquivo de testes ${vscode.workspace.asRelativePath(existingUri)}?`,
				"Aplicar",
				"Descartar"
			);
			proposals.delete(proposed.toString());
			return choice === "Aplicar" ? applyReplace() : "discarded";
		}
		return applyReplace();
	}

	const targetRel = defaultTestFilePath(relSource, doc.languageId);
	const parts = targetRel.split("/");
	const targetUri = vscode.Uri.joinPath(folder.uri, ...parts);
	if (parts.length > 1) {
		await vscode.workspace.fs.createDirectory(vscode.Uri.joinPath(folder.uri, ...parts.slice(0, -1)));
	}
	await vscode.workspace.fs.writeFile(targetUri, new TextEncoder().encode(`${result.trimEnd()}\n`));
	const createdDoc = await vscode.workspace.openTextDocument(targetUri);
	await vscode.window.showTextDocument(createdDoc, vscode.ViewColumn.Beside);
	vscode.window.setStatusBarMessage(`CodeLens IA: arquivo de testes criado em ${targetRel}${source ? ` · ${source}` : ""}.`, 6000);
	return "opened";
}

/** Coloca o resultado no código (ou cria/atualiza o arquivo de testes correspondente). */
export async function deliver(p: Prepared, result: string): Promise<Outcome> {
	const { doc, lines, job } = p;

	if (p.type === "newFile") {
		return deliverTestFile(doc, job, result, p.source, p.existingTestUri);
	}

	const edit = p.type === "doc" ? buildDocEdit(lines, job.sigLine, p.top, job.endLine, doc.languageId, result) : buildReplaceEdit(lines, p.top, job.endLine, result);

	const apply = async (): Promise<Outcome> => {
		if (doc.version !== p.version) {
			vscode.window.showWarningMessage("CodeLens IA: o arquivo mudou durante a geração. Nada foi aplicado.");
			return "stale";
		}
		await applyEdit(doc, edit);
		vscode.window.setStatusBarMessage(`CodeLens IA: "${job.action.title}" aplicado em ${job.name}${p.source ? ` · ${p.source}` : ""} (Ctrl+Z desfaz).`, 6000);
		return "applied";
	};

	if (cfg().get<string>("applyMode", "apply") === "diff") {
		const proposed = vscode.Uri.from({ scheme: "codelensAi", path: job.uri.path, query: String(Date.now()) });
		proposals.set(proposed.toString(), applyLineEdit(lines, edit).join("\n"));
		await vscode.commands.executeCommand("vscode.diff", job.uri, proposed, `CodeLens IA · ${job.action.title} · ${job.name}`);
		const choice = await vscode.window.showInformationMessage(`Aplicar "${job.action.title}" em ${job.name}?`, "Aplicar", "Descartar");
		proposals.delete(proposed.toString());
		return choice === "Aplicar" ? apply() : "discarded";
	}
	return apply();
}
