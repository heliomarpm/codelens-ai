# Backlog de Tarefas (`TASKS.md`)

> Atualizado em: 2026-12-26

## P1 — Alta

- [ ] **Definir estrategia de testes para `src/extension.ts`**
  - **Origem:** `discovery`
  - **Motivo:** a orquestracao com a API do VS Code (CodeLens, `@codelens`, `SecretStorage`, SCM) nao possui testes automatizados.
  - **Referencia:** [TESTING.md](./TESTING.md), [src/extension.ts](../src/extension.ts)

## P2 — Media

- [ ] **Configurar linter/formatador no projeto e no CI**
  - **Origem:** `discovery`
  - **Motivo:** nao ha ESLint, Prettier ou `.editorconfig`; apenas `tsc` faz verificacao estatica.
  - **Referencia:** [GUIDELINE.md](./GUIDELINE.md), [.github/workflows/ci.yml](../.github/workflows/ci.yml)

- [ ] **Adicionar medicao de cobertura de codigo nos testes**
  - **Origem:** `discovery`
  - **Motivo:** nao ha ferramenta ou flag de cobertura configurada no script `test`.
  - **Referencia:** [TESTING.md](./TESTING.md), [package.json](../package.json)

- [ ] **Revisar regex `EMOJI_RE` com testes de caracterizacao para eliminar erro do Biome**
  - **Origem:** `refactor`
  - **Motivo:** unico erro restante no `biome check` (`noMisleadingCharacterClass`), mantido intocado na refatoracao para preservar comportamento.
  - **Referencia:** [src/commands/commit.ts](../src/commands/commit.ts#L227), [tests/commit.test.ts](../tests/commit.test.ts)

- [ ] **Atualizar documentacao arquitetural para refletir a nova estrutura de modulos**
  - **Origem:** `refactor`
  - **Motivo:** `ARCHITECTURE.md` e `CONTEXT.md` ainda referenciam os caminhos antigos (`src/commit.ts`, `src/providers.ts`, `src/text.ts`) e descrevem `src/extension.ts` como monolitico.
  - **Referencia:** [ARCHITECTURE.md](./ARCHITECTURE.md), [CONTEXT.md](./CONTEXT.md), [src/extension.ts](../src/extension.ts)

## P3 — Baixa / Confirmacao

- [ ] **Confirmar habilitacao da publicacao automatica (`PUBLISH_MARKETPLACE` e `PUBLISH_OPENVSX`)**
  - **Origem:** `discovery`
  - **Motivo:** jobs de publicacao em `release.yml` estao condicionados a variaveis de repositorio ainda marcadas como `[A CONFIRMAR]`.
  - **Referencia:** [OPERATIONS.md](./OPERATIONS.md), [PRD.md](./PRD.md), [.github/workflows/release.yml](../.github/workflows/release.yml)

- [ ] **Definir metricas de sucesso do produto no `PRD.md`**
  - **Origem:** `discovery`
  - **Motivo:** nao ha metricas de produto documentadas no repositorio.
  - **Referencia:** [PRD.md](./PRD.md)

## Notas da Equipe

_Espaço reservado para anotações manuais da equipe. A skill não altera esta seção._
