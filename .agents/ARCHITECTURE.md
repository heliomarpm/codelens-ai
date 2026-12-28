# Arquitetura do Sistema: CodeLens AI

> Atualizado em: 2026-12-26

## Estilo Arquitetural

- Estilo: Modular enxuto (extensao VS Code sem framework externo).
- Justificativa observada: a logica pura (`src/utils/text.ts`, `src/utils/prompt.ts`, `src/utils/providers.ts`, `src/commands/commit.ts`) esta isolada sem import de `vscode`; a integracao com o VS Code esta dividida por responsabilidade em `src/core/`, `src/execution/` e `src/git/`, mantendo `src/extension.ts` como entrypoint fino.

## Diagrama de Componentes

```mermaid
graph TD
    User["Desenvolvedor (VS Code / SCM)"] --> Ext["src/extension.ts (Entrypoint e wiring de comandos)"]
    Ext --> Core["src/core/ (config, runtime, types, provider)"]
    Ext --> Exec["src/execution/ (copilot, providers-ui, editor, explanation)"]
    Ext --> Git["src/git/ (client, commit-service, commit-plan)"]
    Exec --> Utils["src/utils/ (prompt, providers, text)"]
    Git --> Cmd["src/commands/commit.ts"]
    Utils --> API["APIs Externas (Anthropic, OpenAI, Gemini, DeepSeek, Ollama, Custom)"]
    Exec --> Copilot["GitHub Copilot / VS Code Chat API (opcional)"]
```

## Fluxo Principal de Execucao

1. **Ativacao:** o VS Code carrega `./out/extension.js` em `onStartupFinished` (`package.json`).
2. **CodeLens:** para cada documento nas linguagens configuradas (`codelensAi.languages`), o provider usa _document symbols_ e helpers de `src/text.ts` para posicionar acoes acima da linha de assinatura.
3. **Execucao da acao:**
   - Via chat (`@codelens`): envia o prompt ao chat do VS Code usando o modelo selecionado no chat.
   - Via direta (API ou Copilot direto): chama `src/providers.ts` (ou a API de modelos do VS Code), aplica a alteracao no buffer com `applyLineEdit`/`buildDocEdit` (ou mostra diff / novo arquivo) e registra explicacoes no canal `Output` ou Markdown.
4. **Mensagem de commit:** coleta arquivos _staged_ (ou _unstaged_ quando acionado pelo grupo Changes), filtra lockfiles/binarios e condensa o diff via `src/commit.ts`, chama o provedor configurado, valida o JSON retornado e preenche o campo de mensagem do Source Control sem commitar.

## Modulos e Responsabilidades

| Modulo                   | Responsabilidade                                                                                                                                                                                                             | Dependencias Diretas                                                      |
| :----------------------- | :--------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :------------------------------------------------------------------------ |
| `src/extension.ts`       | Entrypoint fino: `activate`, `deactivate`, `dispatch`, `run`, `more`, `pick`, `selectModel` e registro de comandos                                                                                                           | `vscode`, `core/*`, `execution/*`, `git/*`, `utils/*`                     |
| `src/core/`              | `config.ts` (leitura `codelensAi.*`, overrides, timeout e migracao), `runtime.ts` (canais, `SecretStorage`, `log`, `lmAvailable`), `types.ts`, `provider.ts` (`CodeLensAiProvider`) e `diagnostics.ts` (`DiagnosticCodeActionProvider`) | `vscode`, `utils/*`                                                       |
| `src/execution/`         | `copilot.ts` (chat `@codelens` e modelos Copilot), `providers-ui.ts` (UI de provedores, `SecretStorage` e `executeApiGeneration`), `editor.ts` (`prepare`, `deliver`, `applyEdit`) e `explanation.ts`                        | `vscode`, `core/*`, `utils/*`                                             |
| `src/git/`               | `client.ts` (API Git e `gitExec`), `commit-service.ts` (`runCommitTask`, retry, instrucoes, emoji, fallback), `commit-plan.ts` (divisao em commits e `PlanLensProvider`) e `pr-service.ts` (descricao de PR / Release Notes) | `vscode`, `core/*`, `execution/*`, `commands/commit.ts`, `commands/pr.ts` |
| `src/commands/commit.ts` | Prompt de commit, condensacao de diff, parse e normalizacao de JSON, renderizacao Conventional Commits com emoji e deteccao de breaking change                                                                               | nenhuma interna                                                           |
| `src/commands/pr.ts`     | Prompt puro para geracao de descricao de Pull Request / Release Notes                                                                                                                                                        | `commands/commit.ts` (tipo)                                               |
| `src/utils/providers.ts` | Presets, validacao de `baseUrl` HTTPS/localhost, construcao/parse de requisicoes OpenAI e Anthropic, listagem de modelos e mapeamento de erros HTTP                                                                          | nenhuma interna (usa `fetch` injetavel)                                   |
| `src/utils/text.ts`      | Indentacao, dedent, extracao de blocos de codigo, deteccao de docblocks/docstrings e heuristica de simbolos de teste                                                                                                         | nenhuma interna                                                           |
| `src/utils/prompt.ts`    | `splitLines`, `renderPromptTemplate`, `formatHint`, `resolveActionVia` e `isQuotaError`                                                                                                                                      | nenhuma interna                                                           |
| `src/utils/diagnostics.ts` | Helpers puros para prompts de explicacao e correcao de diagnosticos (`Error` / `Warning`)                                                                                                                                  | nenhuma interna                                                           |

## Pontos de Extensao

- Novas acoes CodeLens podem ser adicionadas em `codelensAi.actions` no `settings.json` ou nos defaults de `package.json`.
- Overrides por acao via `codelensAi.actionOverrides` (`provider` e `model`).
- Novos provedores compativeis com OpenAI/Anthropic podem ser configurados via `codelensAi.providers.custom`.
- Instrucoes de commit da equipe via `.codelensAi/commit.md` (lido apenas em workspaces confiaveis).

## Riscos Arquiteturais Observados

- A maior parte da orquestracao e da integracao com a API do VS Code concentra-se em `src/extension.ts`, dificultando testes automatizados sem harness do VS Code.
- A deteccao de simbolos depende de extensoes de linguagem externas fornecerem _document symbols_ (`README.md`).

## Notas da Equipe

_Espaço reservado para anotações manuais da equipe. A skill não altera esta seção._
