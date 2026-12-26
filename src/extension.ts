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
  isTestSymbol,
  signatureLine,
  splitAnswer,
} from './text';

type ActionType = 'replace' | 'doc' | 'newFile' | 'chat';
type Via = 'chat' | 'direct';

interface LensAction {
  id: string;
  title: string;
  prompt: string;
  type?: ActionType;
  via?: Via;
  more?: boolean;
  hideInTests?: boolean;
  enabled?: boolean;
}

interface Job {
  uri: vscode.Uri;
  sigLine: number;
  endLine: number;
  name: string;
  action: LensAction;
  input?: string;
  at: number;
}

interface Prepared {
  job: Job;
  doc: vscode.TextDocument;
  lines: string[];
  top: number;
  version: number;
  basePrompt: string;
  type: Exclude<ActionType, 'chat'>;
}

const SECTION = 'codelensAi';
const cfg = () => vscode.workspace.getConfiguration(SECTION);
const splitLines = (text: string) => text.split(/\r?\n/);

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

const WHAT: Record<Exclude<ActionType, 'chat'>, string> = {
  replace: 'o trecho completo reescrito (mesma linguagem)',
  doc: 'apenas o comentário de documentação, sem a assinatura nem o corpo do método',
  newFile: 'o arquivo de testes completo',
};

function formatHint(type: Exclude<ActionType, 'chat'>, withExplanation: boolean): string {
  return withExplanation
    ? `FORMATO DA RESPOSTA: um único bloco de código contendo ${WHAT[type]}, seguido de uma explicação curta em português (até 6 tópicos) do que mudou e por quê. Nada antes do bloco de código.`
    : `FORMATO DA RESPOSTA: responda SOMENTE com um único bloco de código contendo ${WHAT[type]}, sem texto antes ou depois do bloco.`;
}

let state: vscode.Memento;
let pending: Job | undefined;
let out: vscode.OutputChannel;

const log = (m: string) => out.appendLine(`[${new Date().toISOString()}] ${m}`);

function describe(err: unknown): string {
  if (err instanceof vscode.LanguageModelError) return `[${err.code}] ${err.message}`;
  return err instanceof Error ? err.message : String(err);
}

function activeActions(): LensAction[] {
  return cfg().get<LensAction[]>('actions', []).filter(a => a.enabled !== false);
}

function viaOf(a: LensAction): Via {
  if (a.via) return a.via;
  return a.type === 'doc' || a.type === 'newFile' ? 'direct' : 'chat';
}

// ───────────────────────── CodeLens ─────────────────────────

class CodeLensAiProvider implements vscode.CodeLensProvider {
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
    const inTestFile = cfg()
      .get<string[]>('testFilePatterns', [])
      .some(pattern => vscode.languages.match({ pattern }, doc) > 0);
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
            // Em código de teste, esconde as ações marcadas com hideInTests (padrão: Testes).
            const isTest = inTestFile || isTestSymbol(lines, declarationTop(lines, sig), sig, ident);
            const shown = isTest ? actions.filter(x => !x.hideInTests) : actions;
            for (const a of shown.filter(x => !x.more)) {
              lenses.push(
                new vscode.CodeLens(at, {
                  title: a.title,
                  tooltip: `${a.title}: ${s.name}`,
                  command: 'codelensAi.run',
                  arguments: [doc.uri, sig, s.range.end.line, s.name, a.id],
                })
              );
            }
            const extra = shown.filter(x => x.more);
            if (extra.length) {
              lenses.push(
                new vscode.CodeLens(at, {
                  title: 'Mais…',
                  tooltip: extra.map(x => x.title).join(' · '),
                  command: 'codelensAi.more',
                  arguments: [doc.uri, sig, s.range.end.line, s.name],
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

// ───────────────────────── Modelo ─────────────────────────

interface ModelChoice {
  model?: vscode.LanguageModelChat;
  cancelled?: boolean;
}

let lastModelLabel = '';

async function chooseModel(models: vscode.LanguageModelChat[], placeholder: string) {
  const items = models.map(m => ({ label: m.name, description: `${m.vendor} · ${m.family}`, detail: m.id, model: m }));
  return (await vscode.window.showQuickPick(items, { placeHolder: placeholder, matchOnDescription: true }))?.model;
}

async function pickModel(): Promise<ModelChoice> {
  // Ações diretas não enxergam o seletor do chat: usa o modelo fixado, senão o último visto no chat.
  const saved = cfg().get<string>('modelId', '') || state.get<string>('lastChatModelId', '');
  if (saved) {
    const m = await vscode.lm.selectChatModels({ id: saved });
    if (m.length) return { model: m[0] };
    log(`modelo "${saved}" não está disponível; escolhendo outro.`);
  }

  const all = await vscode.lm.selectChatModels({});
  const copilot = all.filter(m => m.vendor === 'copilot');
  const pool = copilot.length ? copilot : all;
  log(`modelos disponíveis: ${all.map(m => `${m.vendor}/${m.id}`).join(', ') || 'nenhum'}`);
  if (!pool.length) return {};
  if (pool.length === 1) return { model: pool[0] };

  // Primeira ação direta sem modelo definido: pergunta uma vez e grava a escolha.
  const chosen = await chooseModel(
    pool,
    'Qual modelo usar nas ações diretas? Dica: o mesmo selecionado no chat. A escolha fica salva.'
  );
  if (!chosen) return { cancelled: true };
  await cfg().update('modelId', chosen.id, vscode.ConfigurationTarget.Global);
  return { model: chosen };
}

async function askModel(prompt: string, title: string): Promise<string | undefined> {
  const picked = await pickModel();
  if (picked.cancelled) return undefined;
  if (!picked.model) throw new Error('Nenhum modelo de linguagem disponível (instale/entre no GitHub Copilot).');
  const model = picked.model;
  lastModelLabel = model.name;
  log(`usando modelo ${model.vendor}/${model.id}`);

  return vscode.window.withProgress(
    { location: vscode.ProgressLocation.Notification, title, cancellable: true },
    async (_p, token) => {
      const response = await model.sendRequest([vscode.LanguageModelChatMessage.User(prompt)], {}, token);
      let text = '';
      for await (const chunk of response.text) text += chunk;
      return token.isCancellationRequested ? undefined : text;
    }
  );
}

const isQuotaError = (msg: string) => /credit|quota|limit/i.test(msg);

// ───────────────────────── Aplicação no código ─────────────────────────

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

async function prepare(job: Job): Promise<Prepared | undefined> {
  const doc = await vscode.workspace.openTextDocument(job.uri);
  await vscode.window.showTextDocument(doc, { preview: false, preserveFocus: true });
  const lines = splitLines(doc.getText());
  const top = declarationTop(lines, job.sigLine);
  const code = dedent(lines.slice(top, job.endLine + 1).join('\n'));
  const type = (job.action.type ?? 'replace') as ActionType;
  if (type === 'chat') return undefined;
  const basePrompt = job.action.prompt.replace(/\{\{(\w+)\}\}/g, (_, k) => {
    const vars: Record<string, string> = {
      code,
      language: doc.languageId,
      file: vscode.workspace.asRelativePath(job.uri),
      name: job.name,
      input: job.input ?? '',
    };
    return vars[k] ?? '';
  });
  return { job, doc, lines, top, version: doc.version, basePrompt, type };
}

type Outcome = 'applied' | 'discarded' | 'stale' | 'opened';

/** Coloca o resultado no código (ou em um novo editor, no caso de testes). */
async function deliver(p: Prepared, result: string): Promise<Outcome> {
  const { doc, lines, job } = p;

  if (p.type === 'newFile') {
    const t = await vscode.workspace.openTextDocument({ language: doc.languageId, content: result });
    await vscode.window.showTextDocument(t, vscode.ViewColumn.Beside);
    return 'opened';
  }

  const edit =
    p.type === 'doc'
      ? buildDocEdit(lines, job.sigLine, p.top, job.endLine, doc.languageId, result)
      : buildReplaceEdit(lines, p.top, job.endLine, result);

  const apply = async (): Promise<Outcome> => {
    if (doc.version !== p.version) {
      vscode.window.showWarningMessage('CodeLens AI: o arquivo mudou durante a geração. Nada foi aplicado.');
      return 'stale';
    }
    await applyEdit(doc, edit);
    vscode.window.setStatusBarMessage(`CodeLens AI: "${job.action.title}" aplicado em ${job.name} (Ctrl+Z desfaz).`, 6000);
    return 'applied';
  };

  if (cfg().get<string>('applyMode', 'apply') === 'diff') {
    const proposed = vscode.Uri.from({ scheme: 'codelens-ai', path: job.uri.path, query: String(Date.now()) });
    proposals.set(proposed.toString(), applyLineEdit(lines, edit).join('\n'));
    await vscode.commands.executeCommand('vscode.diff', job.uri, proposed, `CodeLens AI · ${job.action.title} · ${job.name}`);
    const choice = await vscode.window.showInformationMessage(
      `Aplicar "${job.action.title}" em ${job.name}?`,
      'Aplicar',
      'Descartar'
    );
    proposals.delete(proposed.toString());
    return choice === 'Aplicar' ? apply() : 'discarded';
  }
  return apply();
}

// ───────────────────────── Caminho direto ─────────────────────────

async function runDirect(job: Job, retried = false) {
  const p = await prepare(job);
  if (!p) return;
  const prompt = `${p.basePrompt}\n\n${formatHint(p.type, false)}`;

  let answer: string | undefined;
  try {
    answer = await askModel(prompt, `CodeLens AI · ${job.action.title} · ${job.name}…`);
  } catch (err) {
    const msg = describe(err);
    log(`falha em "${job.action.id}" (${job.name}) com ${lastModelLabel || 'modelo desconhecido'}: ${msg}`);
    if (cfg().get<boolean>('fallbackToChat', false)) {
      await sendPlainChat(p.basePrompt);
      vscode.window.showInformationMessage(`CodeLens AI: não consegui gerar direto (${msg}). Abri o chat.`);
      return;
    }
    const quota = isQuotaError(msg);
    const text = quota
      ? `CodeLens AI: o modelo "${lastModelLabel}" atingiu o limite de créditos do Copilot. Escolha outro modelo (por exemplo, um que o seu chat ainda aceite).`
      : `CodeLens AI: não consegui gerar direto no código. ${msg}`;
    const choice = await vscode.window.showErrorMessage(
      text,
      quota ? 'Escolher outro modelo' : 'Escolher modelo',
      'Abrir no chat',
      'Ver log'
    );
    if (choice === 'Escolher outro modelo' || choice === 'Escolher modelo') {
      if ((await selectModel()) && !retried) await runDirect(job, true);
    } else if (choice === 'Abrir no chat') await sendPlainChat(p.basePrompt);
    else if (choice === 'Ver log') out.show();
    return;
  }
  if (answer === undefined) return;

  const code = extractCode(answer);
  if (!code.trim()) {
    vscode.window.showWarningMessage('CodeLens AI: o modelo não devolveu código.');
    return;
  }
  await deliver(p, code);
}

// ───────────────────────── Caminho via chat (participante) ─────────────────────────

async function sendPlainChat(prompt: string) {
  const chatCommand = cfg().get<string>('chatCommand', 'workbench.action.chat.open');
  try {
    await vscode.commands.executeCommand(chatCommand, { query: prompt });
  } catch {
    await vscode.env.clipboard.writeText(prompt);
    vscode.window.showWarningMessage(
      `CodeLens AI: não consegui abrir o chat (${chatCommand}). O prompt foi copiado para a área de transferência.`
    );
  }
}

async function runViaChat(job: Job) {
  pending = job;
  try {
    // mode "ask": participantes (@) não existem no modo Agent.
    await vscode.commands.executeCommand('workbench.action.chat.open', {
      query: `@codelens ${job.action.title}: ${job.name}`,
      mode: 'ask',
    });
  } catch {
    pending = undefined;
    await runDirect(job);
    return;
  }
  // Se o participante não responder (IDE sem suporte), não deixa o job pendurado.
  setTimeout(() => {
    if (pending === job) {
      pending = undefined;
      vscode.window.showWarningMessage(
        'CodeLens AI: o chat não acionou o participante @codelens. Defina "via": "direct" nas ações para aplicar sem o chat.'
      );
    }
  }, 20000);
}

const chatHandler: vscode.ChatRequestHandler = async (request, _ctx, stream, token) => {
  const job = pending && Date.now() - pending.at < 120000 ? pending : undefined;
  pending = undefined;
  if (!job) {
    stream.markdown('Clique em uma ação do CodeLens acima de uma função ou classe para começar.');
    return {};
  }

  try {
    const p = await prepare(job);
    if (!p) return {};
    await state.update('lastChatModelId', request.model.id);

    stream.progress(`${job.action.title} · ${job.name}…`);
    const response = await request.model.sendRequest(
      [vscode.LanguageModelChatMessage.User(`${p.basePrompt}\n\n${formatHint(p.type, true)}`)],
      {},
      token
    );
    let text = '';
    for await (const chunk of response.text) text += chunk;

    const { code, explanation } = splitAnswer(text);
    if (!code.trim()) {
      stream.markdown(`${text}\n\n_Não encontrei bloco de código na resposta; nada foi aplicado._`);
      return {};
    }

    const outcome = await deliver(p, code);
    const status: Record<Outcome, string> = {
      applied: 'aplicado em',
      opened: 'gerado para',
      discarded: 'descartado para',
      stale: 'não aplicado (o arquivo mudou) em',
    };
    stream.markdown(`**${job.action.title}** ${status[outcome]} `);
    stream.anchor(new vscode.Location(job.uri, new vscode.Position(job.sigLine, 0)), job.name);
    stream.markdown(outcome === 'applied' ? ' (`Ctrl+Z` desfaz).' : '.');
    if (explanation) stream.markdown(`\n\n${explanation}`);
  } catch (err) {
    log(`falha no chat (${job.action.id}): ${describe(err)}`);
    stream.markdown(`Não consegui concluir: ${describe(err)}`);
  }
  return {};
};

// ───────────────────────── Comandos ─────────────────────────

async function run(uri: vscode.Uri, sigLine: number, endLine: number, name: string, actionId: string) {
  const action = activeActions().find(a => a.id === actionId);
  if (!action) {
    vscode.window.showWarningMessage(`CodeLens AI: ação "${actionId}" não encontrada.`);
    return;
  }
  let input: string | undefined;
  if (action.prompt.includes('{{input}}')) {
    input = await vscode.window.showInputBox({
      prompt: `${action.title}: o que você quer fazer em ${name}?`,
      placeHolder: 'Ex.: extraia a validação para um método privado',
      ignoreFocusOut: true,
    });
    if (!input?.trim()) return;
  }
  const job: Job = { uri, sigLine, endLine, name, action, input, at: Date.now() };

  if (action.type === 'chat') {
    // Ação só de conversa: envia o prompt ao chat sem aplicar nada.
    const p = await vscode.workspace.openTextDocument(uri);
    const lines = splitLines(p.getText());
    const top = declarationTop(lines, sigLine);
    const code = dedent(lines.slice(top, endLine + 1).join('\n'));
    const prompt = action.prompt
      .replace(/\{\{code\}\}/g, code)
      .replace(/\{\{language\}\}/g, p.languageId)
      .replace(/\{\{file\}\}/g, vscode.workspace.asRelativePath(uri))
      .replace(/\{\{name\}\}/g, name)
      .replace(/\{\{input\}\}/g, input ?? '');
    await sendPlainChat(prompt);
    return;
  }

  if (viaOf(action) === 'chat') await runViaChat(job);
  else await runDirect(job);
}

async function more(uri: vscode.Uri, sigLine: number, endLine: number, name: string) {
  const extra = activeActions().filter(a => a.more);
  const choice = await vscode.window.showQuickPick(
    extra.map(a => ({ label: a.title, id: a.id })),
    { placeHolder: `Mais ações para ${name}` }
  );
  if (choice) await run(uri, sigLine, endLine, name, choice.id);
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
    vscode.window.showInformationMessage('CodeLens AI: nenhum símbolo sob o cursor.');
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

async function selectModel(): Promise<boolean> {
  const models = await vscode.lm.selectChatModels({});
  if (!models.length) {
    vscode.window.showWarningMessage('CodeLens AI: nenhum modelo disponível. Verifique o GitHub Copilot.');
    return false;
  }
  const items = [
    { label: '$(sparkle) Automático', description: 'último modelo usado no chat do CodeLens AI', detail: undefined as string | undefined, id: '' },
    ...models.map(m => ({ label: m.name, description: `${m.vendor} · ${m.family}`, detail: m.id as string | undefined, id: m.id })),
  ];
  const choice = await vscode.window.showQuickPick(items, {
    placeHolder: 'Modelo das ações diretas (Documentar). Ações via chat usam o modelo selecionado no chat.',
    matchOnDescription: true,
  });
  if (!choice) return false;
  await cfg().update('modelId', choice.id, vscode.ConfigurationTarget.Global);
  return true;
}

/** Traz para codelensAi.* as configurações personalizadas de versões antigas (cleanLens.*). */
async function migrateOldSettings(context: vscode.ExtensionContext) {
  if (context.globalState.get('migratedFromCleanLens')) return;
  try {
    const old = vscode.workspace.getConfiguration('cleanLens');
    for (const k of ['enabled', 'chatCommand', 'symbolKinds', 'languages', 'minLines', 'actions', 'modelId', 'fallbackToChat', 'applyMode']) {
      const v = old.inspect(k)?.globalValue;
      if (v === undefined || cfg().inspect(k)?.globalValue !== undefined) continue;
      if (k === 'applyMode' && v === 'chat') continue;
      await cfg().update(k, v, vscode.ConfigurationTarget.Global);
    }
  } catch {
    /* migração é best-effort */
  }
  await context.globalState.update('migratedFromCleanLens', true);
}

export function activate(context: vscode.ExtensionContext) {
  state = context.globalState;
  out = vscode.window.createOutputChannel('CodeLens AI');
  context.subscriptions.push(out);
  const provider = new CodeLensAiProvider();
  void migrateOldSettings(context);

  context.subscriptions.push(
    // Seletor '*' tem pontuação menor que o de uma linguagem específica; assim os botões ficam
    // DEPOIS do contador de referências do servidor de linguagem. O filtro de linguagem é feito
    // dentro do provider (codelensAi.languages).
    vscode.languages.registerCodeLensProvider('*', provider),
    vscode.workspace.registerTextDocumentContentProvider('codelens-ai', new ProposalProvider()),
    vscode.chat.createChatParticipant('codelens-ai.assistant', chatHandler),
    vscode.commands.registerCommand('codelensAi.run', run),
    vscode.commands.registerCommand('codelensAi.more', more),
    vscode.commands.registerCommand('codelensAi.pick', pick),
    vscode.commands.registerCommand('codelensAi.selectModel', selectModel),
    vscode.workspace.onDidChangeConfiguration(e => {
      if (e.affectsConfiguration(SECTION)) provider.refresh();
    })
  );
}

export function deactivate() {}
