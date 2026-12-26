# Backlog de Tarefas (`TASKS.md`)

> Atualizado em: 2026-12-26

## P1 — Alta

- [x] **Definir estrategia de testes para `src/extension.ts`**
  - **Origem:** `discovery`
  - **Motivo:** a orquestracao com a API do VS Code (CodeLens, `@codelens`, `SecretStorage`, SCM) nao possui testes automatizados.
  - **Referencia:** [TESTING.md](./TESTING.md), [src/extension.ts](../src/extension.ts)
  - **Evidencia:** estratégia definida e aplicada com Vitest + `vi.mock("vscode")`; 4 novas suítes criadas ([config.test.ts](../tests/config.test.ts), [provider.test.ts](../tests/provider.test.ts), [editor.test.ts](../tests/editor.test.ts), [commit-service.test.ts](../tests/commit-service.test.ts)), 8/8 arquivos e 32 testes passando.

- [x] **Expandir testes unitários com mock `vscode` para `copilot`, `providers-ui` e `commit-plan`**
  - **Origem:** `refactor`
  - **Motivo:** completar a cobertura dos módulos extraídos de `src/extension.ts`.
  - **Referencia:** [src/execution/copilot.ts](../src/execution/copilot.ts), [src/execution/providers-ui.ts](../src/execution/providers-ui.ts), [src/git/commit-plan.ts](../src/git/commit-plan.ts)
  - **Evidencia:** criadas [tests/copilot.test.ts](../tests/copilot.test.ts), [tests/providers-ui.test.ts](../tests/providers-ui.test.ts) e [tests/commit-plan.test.ts](../tests/commit-plan.test.ts); `npm run test` com 11/11 arquivos e 42 testes passando.

## P2 — Media

- [x] **Configurar linter/formatador no projeto e no CI**
  - **Origem:** `discovery`
  - **Motivo:** nao ha ESLint, Prettier ou `.editorconfig`; apenas `tsc` faz verificacao estatica.
  - **Referencia:** [GUIDELINE.md](./GUIDELINE.md), [biome.json](../biome.json), [.github/workflows/ci.yml](../.github/workflows/ci.yml)
  - **Evidencia:** Biome configurado em `biome.json` e scripts `check`/`lint`/`format` no `package.json`; `npx biome check src tests` com 0 erros.

- [x] **Adicionar medicao de cobertura de codigo nos testes**
  - **Origem:** `discovery`
  - **Motivo:** nao ha ferramenta ou flag de cobertura configurada no script `test`.
  - **Referencia:** [TESTING.md](./TESTING.md), [package.json](../package.json), [vitest.config.mts](../vitest.config.mts)
  - **Evidencia:** `@vitest/coverage-v8` configurado em `vitest.config.mts` e script `npm run test:c` no `package.json`.

- [x] **Revisar regex `EMOJI_RE` com testes de caracterizacao para eliminar erro do Biome**
  - **Origem:** `refactor`
  - **Motivo:** unico erro restante no `biome check` (`noMisleadingCharacterClass`), mantido intocado na refatoracao para preservar comportamento.
  - **Referencia:** [src/commands/commit.ts](../src/commands/commit.ts#L227), [tests/commit.test.ts](../tests/commit.test.ts)
  - **Evidencia:** convertido para alternância em `src/commands/commit.ts`, adicionados testes de caracterização em `tests/commit.test.ts`, `biome check src tests` com 0 erros e `npm run test` com 8/8 arquivos (32 testes) verdes.

- [x] **Atualizar documentacao arquitetural para refletir a nova estrutura de modulos**
  - **Origem:** `refactor`
  - **Motivo:** `ARCHITECTURE.md` e `CONTEXT.md` ainda referenciam os caminhos antigos (`src/commit.ts`, `src/providers.ts`, `src/text.ts`) e descrevem `src/extension.ts` como monolitico.
  - **Referencia:** [ARCHITECTURE.md](./ARCHITECTURE.md), [CONTEXT.md](./CONTEXT.md), [src/extension.ts](../src/extension.ts)
  - **Evidencia:** diagrama, tabela de módulos, topologia, scripts e stack (Vitest/Biome) atualizados em `ARCHITECTURE.md` e `CONTEXT.md`.

## P3 — Baixa / Confirmacao

- [x] **Confirmar habilitacao da publicacao automatica (`PUBLISH_MARKETPLACE` e `PUBLISH_OPENVSX`)**
  - **Origem:** `discovery`
  - **Motivo:** jobs de publicacao em `release.yml` estao condicionados a variaveis de repositorio ainda marcadas como `[A CONFIRMAR]`.
  - **Referencia:** [OPERATIONS.md](./OPERATIONS.md), [PRD.md](./PRD.md), [.github/workflows/release.yml](../.github/workflows/release.yml)
  - **Evidencia:** confirmado em 2026-12-26 — manter desabilitado por enquanto; registrado em [PRD.md](./PRD.md).

- [x] **Definir metricas de sucesso do produto no `PRD.md`**
  - **Origem:** `discovery`
  - **Motivo:** nao ha metricas de produto documentadas no repositorio.
  - **Referencia:** [PRD.md](./PRD.md)
  - **Evidencia:** confirmado em 2026-12-26 — métrica principal definida como número de instalações; registrado em [PRD.md](./PRD.md).

- [ ] **Adicionar smoke test de integração real com `@vscode/test-cli`**
  - **Origem:** `manual`
  - **Motivo:** validar `activate()`, registro dos comandos `codelensAi.*` no `package.json` real e geração de CodeLens em fixture TypeScript com host real do VS Code (rodando sob demanda ou no CI via `xvfb-run`).
  - **Referencia:** [PRD.md](./PRD.md), [TESTING.md](./TESTING.md), [package.json](../package.json)

## Notas da Equipe

_Espaço reservado para anotações manuais da equipe. A skill não altera esta seção._
