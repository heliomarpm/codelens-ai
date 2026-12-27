import * as vscode from "vscode";
import { splitLines } from "../utils/prompt";
import { declarationTop, identOf, isFunctionLikeDecl, isTestSymbol, signatureLine } from "../utils/text";
import { activeActions, cfg } from "./config";
import type { LensAction } from "./types";

const KIND_MAP: Record<string, vscode.SymbolKind> = {
	Class: vscode.SymbolKind.Class,
	Interface: vscode.SymbolKind.Interface,
	Struct: vscode.SymbolKind.Struct,
	Function: vscode.SymbolKind.Function,
	Method: vscode.SymbolKind.Method,
	Constructor: vscode.SymbolKind.Constructor,
	Object: vscode.SymbolKind.Object,
};

// Contêineres onde vale a pena descer para achar métodos.
const CONTAINERS = new Set<vscode.SymbolKind>([
	vscode.SymbolKind.Class,
	vscode.SymbolKind.Interface,
	vscode.SymbolKind.Struct,
	vscode.SymbolKind.Namespace,
	vscode.SymbolKind.Module,
	vscode.SymbolKind.Object,
]);

// TypeScript/JavaScript: `const X = { ... }` e `const f = () => {}` chegam como Constant/Variable/Property/Field.
const VALUE_KINDS = new Set<vscode.SymbolKind>([vscode.SymbolKind.Constant, vscode.SymbolKind.Variable, vscode.SymbolKind.Property, vscode.SymbolKind.Field]);

interface LensContext {
	doc: vscode.TextDocument;
	lines: string[];
	actions: LensAction[];
	kinds: Set<vscode.SymbolKind>;
	minLines: number;
	inTestFile: boolean;
	seen: Set<string>;
	lenses: vscode.CodeLens[];
}

function resolveSymbolKindAndSig(symbol: vscode.DocumentSymbol, lines: string[], ident: string): { kind: vscode.SymbolKind; sig: number } {
	let kind = symbol.kind;
	let sig = -1;
	if (VALUE_KINDS.has(symbol.kind)) {
		sig = signatureLine(lines, symbol.range.start.line, symbol.range.end.line, symbol.selectionRange.start.line, ident);
		if (isFunctionLikeDecl(lines, sig, symbol.range.end.line)) kind = vscode.SymbolKind.Function;
		else if (symbol.children.length) kind = vscode.SymbolKind.Object;
	}
	return { kind, sig };
}

function appendSymbolLenses(ctx: LensContext, symbol: vscode.DocumentSymbol, sig: number, ident: string): void {
	const at = new vscode.Range(sig, 0, sig, 0);
	const isTest = ctx.inTestFile || isTestSymbol(ctx.lines, declarationTop(ctx.lines, sig), sig, ident);
	const shown = isTest ? ctx.actions.filter((x) => !x.hideInTests) : ctx.actions;
	for (const a of shown.filter((x) => !x.more)) {
		ctx.lenses.push(
			new vscode.CodeLens(at, {
				title: a.title,
				tooltip: `${a.title}: ${symbol.name}`,
				command: "codelens-ai.run",
				arguments: [ctx.doc.uri, sig, symbol.range.end.line, symbol.name, a.id],
			})
		);
	}
	const extra = shown.filter((x) => x.more);
	if (extra.length) {
		ctx.lenses.push(
			new vscode.CodeLens(at, {
				title: "Mais…",
				tooltip: extra.map((x) => x.title).join(" · "),
				command: "codelens-ai.more",
				arguments: [ctx.doc.uri, sig, symbol.range.end.line, symbol.name],
			})
		);
	}
}

function visitSymbols(ctx: LensContext, list: vscode.DocumentSymbol[]): void {
	for (const symbol of list) {
		const ident = identOf(symbol.name);
		const key = `${ident}|${symbol.range.end.line}`;
		const { kind, sig: initialSig } = resolveSymbolKindAndSig(symbol, ctx.lines, ident);

		if (ctx.kinds.has(kind) && !ctx.seen.has(key)) {
			// Âncora na linha da assinatura (não no docblock, que em alguns provedores faz parte do range).
			const sig = initialSig >= 0 ? initialSig : signatureLine(ctx.lines, symbol.range.start.line, symbol.range.end.line, symbol.selectionRange.start.line, ident);
			if (symbol.range.end.line - sig + 1 >= ctx.minLines) {
				ctx.seen.add(key);
				appendSymbolLenses(ctx, symbol, sig, ident);
			}
		}

		// Desce apenas em contêineres (classe → métodos), nunca em funções internas.
		if (CONTAINERS.has(kind) && symbol.children.length) {
			visitSymbols(ctx, symbol.children);
		}
	}
}

export class CodeLensAiProvider implements vscode.CodeLensProvider {
	private readonly emitter = new vscode.EventEmitter<void>();
	readonly onDidChangeCodeLenses = this.emitter.event;

	refresh(): void {
		this.emitter.fire();
	}

	async provideCodeLenses(doc: vscode.TextDocument, token: vscode.CancellationToken): Promise<vscode.CodeLens[]> {
		if (!cfg().get<boolean>("enabled", true)) return [];
		if (!cfg().get<string[]>("languages", []).includes(doc.languageId)) return [];

		const actions = activeActions();
		if (!actions.length) return [];

		const symbols = await vscode.commands.executeCommand<vscode.DocumentSymbol[]>("vscode.executeDocumentSymbolProvider", doc.uri);
		if (!symbols || token.isCancellationRequested) return [];

		const kinds = new Set(
			cfg()
				.get<string[]>("symbolKinds", [])
				.map((k) => KIND_MAP[k])
				.filter((k) => k !== undefined)
		);
		const inTestFile = cfg()
			.get<string[]>("testFilePatterns", [])
			.some((pattern) => vscode.languages.match({ pattern }, doc) > 0);

		const ctx: LensContext = {
			doc,
			lines: splitLines(doc.getText()),
			actions,
			kinds,
			minLines: cfg().get<number>("minLines", 3),
			inTestFile,
			seen: new Set<string>(),
			lenses: [],
		};
		visitSymbols(ctx, symbols);
		return ctx.lenses;
	}
}
