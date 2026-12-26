import * as vscode from 'vscode';
import {
  LineEdit,
  applyLineEdit,
  buildDocEdit,
  buildReplaceEdit,
  declarationTop,
  dedent,
  extractCode,
  identOf,
  signatureLine,
} from './text';

type ActionType = 'replace' | 'doc' | 'newFile' | 'chat';

interface LensAction {
  id: string;
  title: string;
  prompt: string;
  type?: ActionType;
  enabled?: boolean;
}

const KIND_MAP: Record<string, vscode.SymbolKind> = {
  Class: vscode.SymbolKind.Class,
  Interface: vscode.SymbolKind.Interface,
  Struct: vscode.SymbolKind.Struct,
  Function: vscode.SymbolKind.Function,
  Method: vscode.SymbolKind.Method,
  Constructor: vscode.SymbolKind.Constructor,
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

const FORMAT_HINT: Record<Exclude<ActionType, 'chat'>, string> = {
  replace:
    'FORMATO DA RESPOSTA: responda SOMENTE com um único bloco de código contendo o trecho completo reescrito (mesma linguagem), sem texto antes ou depois do bloco.',
  doc:
    'FORMATO DA RESPOSTA: responda SOMENTE com um único bloco de código contendo apenas o comentário de documentação, sem a assinatura nem o corpo do método.',
  newFile:
    'FORMATO DA RESPOSTA: responda SOMENTE com um único bloco de código contendo o arquivo de testes completo, sem texto antes ou depois do bloco.',
};

const cfg = () => vscode.workspace.getConfiguration('cleanLens');

function activeActions(): LensAction[] {
  return cfg().get<LensAction[]>('actions', []).filter(a => a.enabled !== false);
}

const splitLines = (text: string) => text.split(/\r?\n/);

class CleanLensProvider implements vscode.CodeLensProvider {
  private readonly emitter = new vscode.EventEmitter<void>();
  readonly onDidChangeCodeLenses = this.emitter.event;

  refresh() {
    this.emitter.fire();
  }

  async provideCodeLenses(doc: vscode.TextDocument, token: vscode.CancellationToken) {
    if (!cfg().get<boolean>('enabled', true)) return [];
    if (!cfg().get<string[]>('languages', []).includes(doc.languageId)) return [];

    const actions = activeActions();
    if (!actions.length) return [];

    const kinds = new Set(
      cfg().get<string[]>('symbolKinds', []).map(k => KIND_MAP[k]).filter(k => k !== undefined)
    );
    const minLines = cfg().get<number>('minLines', 3);

    const symbols = await vscode.commands.executeCommand<vscode.DocumentSymbol[]>(
      'vscode.executeDocumentSymbolProvider',
      doc.uri
    );
    if (!symbols || token.isCancellationRequested) return [];

    const lines = splitLines(doc.getText());
    const lenses: vscode.CodeLens[] = [];
    // Vários provedores de símbolos (ex.: duas extensões de PHP) podem devolver o mesmo símbolo.
    const seen = new Set<string>();

    const visit = (list: vscode.DocumentSymbol[]) => {
      for (const s of list) {
        const ident = identOf(s.name);
        const key = `${ident}|${s.range.end.line}`;
        if (kinds.has(s.kind) && !seen.has(key)) {
          // Âncora na linha da assinatura (não no docblock, que em alguns provedores faz parte do range).
          const sig = signatureLine(lines, s.range.start.line, s.range.end.line, s.selectionRange.start.line, ident);
          if (s.range.end.line - sig + 1 >= minLines) {
            seen.add(key);
            const at = new vscode.Range(sig, 0, sig, 0);
            for (const a of actions) {
              lenses.push(
                new vscode.CodeLens(at, {
                  title: a.title,
                  tooltip: `${a.title}: ${s.name}`,
                  command: 'cleanLens.run',
                  arguments: [doc.uri, sig, s.range.end.line, s.name, a.id],
                })
              );
            }
          }
        }
        // Desce apenas em contêineres (classe → métodos), nunca em funções internas.
        if (CONTAINERS.has(s.kind) && s.children.length) visit(s.children);
      }
    };
    visit(symbols);
    return lenses;
  }
}

function render(template: string, vars: Record<string, string>): string {
  return template.replace(/\{\{(\w+)\}\}/g, (_, k) => vars[k] ?? '');
}

async function sendToChat(prompt: string, reason?: string) {
  const chatCommand = cfg().get<string>('chatCommand', 'workbench.action.chat.open');
  try {
    await vscode.commands.executeCommand(chatCommand, { query: prompt });
  } catch {
    await vscode.env.clipboard.writeText(prompt);
    vscode.window.showWarningMessage(
      `Clean Lens: não consegui abrir o chat (${chatCommand}). O prompt foi copiado para a área de transferência.`
    );
    return;
  }
  if (reason) vscode.window.showInformationMessage(`Clean Lens: ${reason}`);
}

async function pickModel(): Promise<vscode.LanguageModelChat | undefined> {
  const id = cfg().get<string>('modelId', '');
  const models = await vscode.lm.selectChatModels(id ? { id } : { vendor: 'copilot' });
  if (models.length) return models[0];
  if (id) {
    const any = await vscode.lm.selectChatModels({ vendor: 'copilot' });
    return any[0];
  }
  return undefined;
}

/** Devolve o texto da resposta, ou undefined se o usuário cancelou. Lança erro se não houver modelo/acesso. */
async function askModel(prompt: string, title: string): Promise<string | undefined> {
  return vscode.window.withProgress(
    { location: vscode.ProgressLocation.Notification, title, cancellable: true },
    async (_progress, token) => {
      const model = await pickModel();
      if (!model) throw new Error('Nenhum modelo de linguagem disponível (instale/entre no GitHub Copilot).');
      const response = await model.sendRequest([vscode.LanguageModelChatMessage.User(prompt)], {}, token);
      let text = '';
      for await (const chunk of response.text) text += chunk;
      return token.isCancellationRequested ? undefined : text;
    }
  );
}

// Provedor de conteúdo para o modo "diff".
const proposals = new Map<string, string>();
class ProposalProvider implements vscode.TextDocumentContentProvider {
  provideTextDocumentContent(uri: vscode.Uri): string {
    return proposals.get(uri.toString()) ?? '';
  }
}

async function applyEdit(doc: vscode.TextDocument, e: LineEdit): Promise<boolean> {
  const eol = doc.eol === vscode.EndOfLine.CRLF ? '\r\n' : '\n';
  const textLines = e.text.split('\n');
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

async function run(uri: vscode.Uri, sigLine: number, endLine: number, name: string, actionId: string) {
  const action = activeActions().find(a => a.id === actionId);
  if (!action) {
    vscode.window.showWarningMessage(`Clean Lens: ação "${actionId}" não encontrada.`);
    return;
  }

  const doc = await vscode.workspace.openTextDocument(uri);
  const editor = await vscode.window.showTextDocument(doc);
  const lines = splitLines(doc.getText());
  const top = declarationTop(lines, sigLine);
  const code = dedent(lines.slice(top, endLine + 1).join('\n'));

  const basePrompt = render(action.prompt, {
    code,
    language: doc.languageId,
    file: vscode.workspace.asRelativePath(uri),
    name,
  });

  const mode = cfg().get<string>('applyMode', 'apply');
  const type: ActionType = action.type ?? 'replace';

  if (mode === 'chat' || type === 'chat') {
    editor.selection = new vscode.Selection(top, 0, endLine, lines[endLine].length);
    await sendToChat(basePrompt);
    return;
  }

  const prompt = `${basePrompt}\n\n${FORMAT_HINT[type]}`;
  const version = doc.version;

  let answer: string | undefined;
  try {
    answer = await askModel(prompt, `Clean Lens · ${action.title} · ${name}…`);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (cfg().get<boolean>('fallbackToChat', true)) {
      await sendToChat(basePrompt, `não consegui usar o modelo direto (${msg}). Abri o chat.`);
    } else {
      vscode.window.showErrorMessage(`Clean Lens: ${msg}`);
    }
    return;
  }
  if (answer === undefined) return;

  const result = extractCode(answer);
  if (!result.trim()) {
    vscode.window.showWarningMessage('Clean Lens: o modelo não devolveu código.');
    return;
  }

  if (type === 'newFile') {
    const t = await vscode.workspace.openTextDocument({ language: doc.languageId, content: result });
    await vscode.window.showTextDocument(t, vscode.ViewColumn.Beside);
    return;
  }

  const edit =
    type === 'doc'
      ? buildDocEdit(lines, sigLine, top, endLine, doc.languageId, result)
      : buildReplaceEdit(lines, top, endLine, result);

  const apply = async () => {
    if (doc.version !== version) {
      vscode.window.showWarningMessage('Clean Lens: o arquivo mudou durante a geração. Nada foi aplicado.');
      return;
    }
    if (await applyEdit(doc, edit)) {
      vscode.window.setStatusBarMessage(`Clean Lens: "${action.title}" aplicado em ${name} (Ctrl+Z desfaz).`, 6000);
    }
  };

  if (mode === 'diff') {
    const proposed = vscode.Uri.from({
      scheme: 'clean-lens',
      path: uri.path,
      query: String(Date.now()),
    });
    proposals.set(proposed.toString(), applyLineEdit(lines, edit).join('\n'));
    await vscode.commands.executeCommand('vscode.diff', uri, proposed, `Clean Lens · ${action.title} · ${name}`);
    const choice = await vscode.window.showInformationMessage(`Aplicar "${action.title}" em ${name}?`, 'Aplicar', 'Descartar');
    proposals.delete(proposed.toString());
    if (choice === 'Aplicar') await apply();
    return;
  }

  await apply();
}

async function pick() {
  const editor = vscode.window.activeTextEditor;
  if (!editor) return;
  const doc = editor.document;

  const symbols = await vscode.commands.executeCommand<vscode.DocumentSymbol[]>(
    'vscode.executeDocumentSymbolProvider',
    doc.uri
  );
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
    vscode.window.showInformationMessage('Clean Lens: nenhum símbolo sob o cursor.');
    return;
  }
  const sym: vscode.DocumentSymbol = found;

  const choice = await vscode.window.showQuickPick(
    activeActions().map(a => ({ label: a.title, id: a.id })),
    { placeHolder: `Ação para ${sym.name}` }
  );
  if (!choice) return;

  const lines = splitLines(doc.getText());
  const sig = signatureLine(lines, sym.range.start.line, sym.range.end.line, sym.selectionRange.start.line, identOf(sym.name));
  await run(doc.uri, sig, sym.range.end.line, sym.name, choice.id);
}

async function selectModel() {
  const models = await vscode.lm.selectChatModels({});
  if (!models.length) {
    vscode.window.showWarningMessage('Clean Lens: nenhum modelo disponível. Verifique o GitHub Copilot.');
    return;
  }
  const items = [
    { label: '$(sparkle) Automático', description: 'primeiro modelo do Copilot', id: '' },
    ...models.map(m => ({ label: m.name, description: `${m.vendor} · ${m.family}`, detail: m.id, id: m.id })),
  ];
  const choice = await vscode.window.showQuickPick(items, { placeHolder: 'Modelo usado pelo Clean Lens' });
  if (choice) await cfg().update('modelId', choice.id, vscode.ConfigurationTarget.Global);
}

export function activate(context: vscode.ExtensionContext) {
  const provider = new CleanLensProvider();

  context.subscriptions.push(
    // Seletor '*' tem pontuação menor que o de uma linguagem específica. Assim os botões ficam
    // DEPOIS do contador de referências do servidor de linguagem. O filtro de linguagem é feito
    // dentro do provider (cleanLens.languages).
    vscode.languages.registerCodeLensProvider('*', provider),
    vscode.workspace.registerTextDocumentContentProvider('clean-lens', new ProposalProvider()),
    vscode.commands.registerCommand('cleanLens.run', run),
    vscode.commands.registerCommand('cleanLens.pick', pick),
    vscode.commands.registerCommand('cleanLens.selectModel', selectModel),
    vscode.workspace.onDidChangeConfiguration(e => {
      if (e.affectsConfiguration('cleanLens')) provider.refresh();
    })
  );
}

export function deactivate() {}
