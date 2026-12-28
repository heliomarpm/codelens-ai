# Backlog de Tarefas (`TASKS.md`)

> Atualizado em: 2026-12-27 · Progresso: 87% (14/16 concluídas)

## Fila de implementação (pendentes)

| Ordem | ID      | Tarefa                                                                  | Prioridade |
| :---: | :------ | :---------------------------------------------------------------------- | :--------: |
|   1   | `T-013` | Exibir pré-visualização de tamanho/tokens antes de enviar diff grande   |     P3     |
|   2   | `T-014` | Adicionar smoke test de integração real com `@vscode/test-cli`          |     P3     |

## P1 — Alta

- [x] **T-001 · Definir estrategia de testes para `src/extension.ts`**
  - **Origem:** `discovery`
  - **Motivo:** a orquestracao com a API do VS Code (CodeLens, `@codelens`, `SecretStorage`, SCM) nao possui testes automatizados.
  - **Referencia:** [TESTING.md](./TESTING.md), [src/extension.ts](../src/extension.ts)
  - **Evidencia:** estratégia definida e aplicada com Vitest + `vi.mock("vscode")`; 4 novas suítes criadas ([config.test.ts](../tests/config.test.ts), [provider.test.ts](../tests/provider.test.ts), [editor.test.ts](../tests/editor.test.ts), [commit-service.test.ts](../tests/commit-service.test.ts)), 8/8 arquivos e 32 testes passando.

- [x] **T-002 · Expandir testes unitários com mock `vscode` para `copilot`, `providers-ui` e `commit-plan`**
  - **Origem:** `refactor`
  - **Motivo:** completar a cobertura dos módulos extraídos de `src/extension.ts`.
  - **Referencia:** [src/execution/copilot.ts](../src/execution/copilot.ts), [src/execution/providers-ui.ts](../src/execution/providers-ui.ts), [src/git/commit-plan.ts](../src/git/commit-plan.ts)
  - **Evidencia:** criadas [tests/copilot.test.ts](../tests/copilot.test.ts), [tests/providers-ui.test.ts](../tests/providers-ui.test.ts) e [tests/commit-plan.test.ts](../tests/commit-plan.test.ts); `npm run test` com 11/11 arquivos e 42 testes passando.

## P2 — Media

- [x] **T-003 · Configurar linter/formatador no projeto e no CI**
  - **Origem:** `discovery`
  - **Motivo:** nao ha ESLint, Prettier ou `.editorconfig`; apenas `tsc` faz verificacao estatica.
  - **Referencia:** [GUIDELINE.md](./GUIDELINE.md), [biome.json](../biome.json), [.github/workflows/ci.yml](../.github/workflows/ci.yml)
  - **Evidencia:** Biome configurado em `biome.json` e scripts `check`/`lint`/`format` no `package.json`; `npx biome check src tests` com 0 erros.

- [x] **T-004 · Adicionar medicao de cobertura de codigo nos testes**
  - **Origem:** `discovery`
  - **Motivo:** nao ha ferramenta ou flag de cobertura configurada no script `test`.
  - **Referencia:** [TESTING.md](./TESTING.md), [package.json](../package.json), [vitest.config.mts](../vitest.config.mts)
  - **Evidencia:** `@vitest/coverage-v8` configurado em `vitest.config.mts` e script `npm run test:c` no `package.json`.

- [x] **T-005 · Revisar regex `EMOJI_RE` com testes de caracterizacao para eliminar erro do Biome**
  - **Origem:** `refactor`
  - **Motivo:** unico erro restante no `biome check` (`noMisleadingCharacterClass`), mantido intocado na refatoracao para preservar comportamento.
  - **Referencia:** [src/commands/commit.ts](../src/commands/commit.ts#L227), [tests/commit.test.ts](../tests/commit.test.ts)
  - **Evidencia:** convertido para alternância em `src/commands/commit.ts`, adicionados testes de caracterização em `tests/commit.test.ts`, `biome check src tests` com 0 erros e `npm run test` com 8/8 arquivos (32 testes) verdes.

- [x] **T-006 · Atualizar documentacao arquitetural para refletir a nova estrutura de modulos**
  - **Origem:** `refactor`
  - **Motivo:** `ARCHITECTURE.md` e `CONTEXT.md` ainda referenciam os caminhos antigos (`src/commit.ts`, `src/providers.ts`, `src/text.ts`) e descrevem `src/extension.ts` como monolitico.
  - **Referencia:** [ARCHITECTURE.md](./ARCHITECTURE.md), [CONTEXT.md](./CONTEXT.md), [src/extension.ts](../src/extension.ts)
  - **Evidencia:** diagrama, tabela de módulos, topologia, scripts e stack (Vitest/Biome) atualizados em `ARCHITECTURE.md` e `CONTEXT.md`.

## P3 — Baixa / Confirmacao

- [x] **T-007 · Confirmar habilitacao da publicacao automatica (`PUBLISH_MARKETPLACE` e `PUBLISH_OPENVSX`)**
  - **Origem:** `discovery`
  - **Motivo:** jobs de publicacao em `release.yml` estao condicionados a variaveis de repositorio ainda marcadas como `[A CONFIRMAR]`.
  - **Referencia:** [OPERATIONS.md](./OPERATIONS.md), [PRD.md](./PRD.md), [.github/workflows/release.yml](../.github/workflows/release.yml)
  - **Evidencia:** confirmado em 2026-12-26 — manter desabilitado por enquanto; registrado em [PRD.md](./PRD.md).

- [x] **T-008 · Definir metricas de sucesso do produto no `PRD.md`**
  - **Origem:** `discovery`
  - **Motivo:** nao ha metricas de produto documentadas no repositorio.
  - **Referencia:** [PRD.md](./PRD.md)
  - **Evidencia:** confirmado em 2026-12-26 — métrica principal definida como número de instalações; registrado em [PRD.md](./PRD.md).

- [x] **T-009 · Implementar fallback automático de provedor/modelo**
  - **Origem:** `manual`
  - **Motivo:** quando o provedor principal estoura cota (`429`/`402`), retorna `5xx` (ex.: `503`) ou excede o timeout, tentar automaticamente `codelensAi.fallbackProvider` / `codelensAi.fallbackModel` antes de falhar.
  - **Referencia:** [src/core/config.ts](../src/core/config.ts), [src/utils/providers.ts](../src/utils/providers.ts), [src/execution/providers-ui.ts](../src/execution/providers-ui.ts), [src/git/commit-service.ts](../src/git/commit-service.ts)
  - **Evidencia:** adicionadas `codelensAi.fallbackProvider`/`fallbackModel` (e em `restrictedConfigurations`), `fallbackChoice()`, `isFallbackEligibleError()`, fallback em `completeText()` e `runApi()`; `npm run test` com 15/15 arquivos (81 testes), `typecheck` e `build` verdes.

- [x] **T-010 · Gerar descrição de Pull Request / Release Notes a partir dos commits**
  - **Origem:** `manual`
  - **Motivo:** reaproveitar `src/git/` e `src/commands/commit.ts` para ler `git log <base>..HEAD` + `diff --stat` e abrir um rascunho Markdown de PR pronto para copiar.
  - **Referencia:** [src/commands/pr.ts](../src/commands/pr.ts), [src/git/pr-service.ts](../src/git/pr-service.ts), [src/extension.ts](../src/extension.ts), [package.json](../package.json)
  - **Evidencia:** comando `codelensAi.commit.prDescription` implementado com menu em `scm/title`, reutilizando `completeText()` (com suporte a fallback automático); testes em [tests/pr.test.ts](../tests/pr.test.ts) e [tests/pr-service.test.ts](../tests/pr-service.test.ts); `npm run test` (17/17 arquivos, 86 testes), `typecheck` e `build` verdes.

- [x] **T-011 · Adicionar ação "Explicar / Corrigir erro" em diagnósticos (Code Action)**
  - **Origem:** `manual`
  - **Motivo:** oferecer correção assistida por IA (💡) em linhas com erros/warnings de `vscode.languages.getDiagnostics`, aplicando via `Ctrl+Z` ou diff.
  - **Referencia:** [src/utils/diagnostics.ts](../src/utils/diagnostics.ts), [src/core/diagnostics.ts](../src/core/diagnostics.ts), [src/extension.ts](../src/extension.ts), [package.json](../package.json)
  - **Evidencia:** `DiagnosticCodeActionProvider`, comandos `codelensAi.diagnostic.fix`/`explain`, helpers puros e testes em [tests/diagnostics.test.ts](../tests/diagnostics.test.ts); `npm run test` (18/18 arquivos, 88 testes), `typecheck` e `build` verdes.

- [x] **T-012 · Salvar histórico e reutilização da última mensagem de commit**
  - **Origem:** `manual`
  - **Motivo:** persistir as últimas mensagens geradas por repositório em `globalState` para restaurar sem nova chamada de API.
  - **Referencia:** [src/git/commit-history.ts](../src/git/commit-history.ts), [src/git/commit-service.ts](../src/git/commit-service.ts), [src/extension.ts](../src/extension.ts), [package.json](../package.json)
  - **Evidencia:** persistência das últimas 10 mensagens por repositório em `globalState`, comando `codelensAi.commit.history` no menu `scm/title`, testes em [tests/commit-history.test.ts](../tests/commit-history.test.ts) e documentação atualizada; `npm run test` (19/19 arquivos, 91 testes), `typecheck` e `build` verdes.

- [ ] **T-013 · Exibir pré-visualização de tamanho/tokens antes de enviar diff grande**
  - **Origem:** `manual`
  - **Motivo:** estimar tokens (`~chars / 4`) e avisar arquivos truncados/omitidos no commit e no `splitAll`.
  - **Referencia:** [src/commands/commit.ts](../src/commands/commit.ts), [src/git/commit-service.ts](../src/git/commit-service.ts), [src/git/commit-plan.ts](../src/git/commit-plan.ts)

- [ ] **T-014 · Adicionar smoke test de integração real com `@vscode/test-cli`**
  - **Origem:** `manual`
  - **Motivo:** validar `activate()`, registro dos comandos `codelensAi.*` no `package.json` real e geração de CodeLens em fixture TypeScript com host real do VS Code (rodando sob demanda ou no CI via `xvfb-run`).
  - **Referencia:** [PRD.md](./PRD.md), [TESTING.md](./TESTING.md), [package.json](../package.json)

- [x] **T-015 · Adicionar presets de provedores com API gratuita (OpenAI-compatíveis)**
  - **Origem:** `manual`
  - **Motivo:** ampliar as alternativas nativas sem depender apenas do Gemini Free Tier (ex.: **Groq**, **OpenRouter** com modelos `:free`, **Cerebras**, **Mistral**, **GitHub Models** e/ou **LM Studio** local).
  - **Referencia:** [src/utils/providers.ts](../src/utils/providers.ts), [src/core/config.ts](../src/core/config.ts), [package.json](../package.json), [README.md](../README.md), [README.pt-Br.md](../README.pt-Br.md)
  - **Criterio de aceite (DoD):** novos presets adicionados em `PRESETS` (todos HTTPS ou `localhost`), enums atualizados em `package.json` (`provider`, `fallbackProvider`, `commit.provider`, `providers`, `actions`, `actionOverrides`), testes unitários cobrindo os novos presets em `tests/providers.test.ts` e `npm run test` / `npm run build` verdes.
  - **Evidencia:** adicionados `groq`, `openrouter`, `cerebras`, `mistral` e `codestral` em `PRESETS`, `package.json`, `README.md`, `README.pt-Br.md` e `tests/providers.test.ts`; `npm run test` (17/17 arquivos, 86 testes), `typecheck` e `build` verdes.

- [x] **T-016 · Documentar provedores suportados e ações disponíveis nos READMEs**
  - **Origem:** `manual`
  - **Dependências:** nenhuma (se `T-015` for concluída antes, já incluir os novos presets)
  - **Motivo:** os arquivos `README.md` e `README.pt-Br.md` não listam os provedores suportados nem explicam cada ação/funcionalidade disponível (para que serve, por que usar e quando usar, ex.: Refatorar).
  - **Referencia:** [README.md](../README.md), [README.pt-Br.md](../README.pt-Br.md), [src/utils/providers.ts](../src/utils/providers.ts), [package.json](../package.json)
  - **Evidencia:** tabelas de ações (com para que serve, por que e quando usar) e de provedores suportados (alinhadas a `PRESETS` em `src/utils/providers.ts`) adicionadas em [README.md](../README.md) e [README.pt-Br.md](../README.pt-Br.md) em 2026-12-27 (alteração somente de documentação; testes não aplicáveis).

## Notas da Equipe

_Espaço reservado para anotações manuais da equipe. A skill não altera esta seção._
