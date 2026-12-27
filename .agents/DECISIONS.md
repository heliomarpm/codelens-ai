# Indice de Decisoes Tecnicas e Arquiteturais

> Atualizado em: 2026-12-26

## Decisoes Registradas

Nao ha pasta de ADRs no repositorio. As decisoes abaixo foram inferidas do codigo, configuracoes e historico Git.

### D-01: Modulos de dominio sem dependencia da API do VS Code

- **Contexto:** extensoes VS Code sao mais lentas e complexas de testar dentro do host do editor.
- **Decisao:** isolar `text.ts`, `providers.ts` e `commit.ts` em TypeScript puro (sem import de `vscode`) e testa-los diretamente no Node.js com `node:assert/strict`.
- **Consequencias:** testes unitarios instantaneos sem dependencias de teste externas; `extension.ts` permanece sem cobertura automatizada.
- **Origem:** `(inferido)` da estrutura de `src/` e `tests/`.

### D-02: Separacao de `tsconfig.json` e `tsconfig.test.json`

- **Contexto:** apos mover os testes para `tests/`, `tsconfig.json` com `rootDir: "src"` e sem `include` passou a gerar erro `TS6059`.
- **Decisao:** restringir `tsconfig.json` a `include: ["src"]` (saida em `out/`) e criar `tsconfig.test.json` com `rootDir: "."` e `outDir: "out-test"` para compilar `src/` e `tests/`.
- **Consequencias:** `out/` contem apenas codigo de producao para o `.vsix`, e `npm run test` compila e executa os testes sem alterar os imports relativos.
- **Origem:** `tsconfig.json`, `tsconfig.test.json`, `package.json`.

### D-03: Publicacao no Marketplace via OIDC (Entra ID)

- **Contexto:** os PATs globais do Azure DevOps foram aposentados em 01/12/2026, conforme comentario em `.github/workflows/release.yml`.
- **Decisao:** usar `azure/login@v3` com `id-token: write` e `--azure-credential` no `vsce publish`, condicionado a `vars.PUBLISH_MARKETPLACE == 'true'`.
- **Consequencias:** elimina tokens de longa duracao no CI para o Marketplace.
- **Origem:** `.github/workflows/release.yml`.

### D-04: Configuracoes de provedor restritas ao nivel de usuario e workspaces confiaveis

- **Contexto:** evitar que um repositorio malicioso redirecione chaves de API ou execute acoes com provedores nao autorizados.
- **Decisao:** `codelens-ai.providers` usa `scope: "application"`, `baseUrl` exige HTTPS (ou HTTP em `localhost`), e `untrustedWorkspaces.restrictedConfigurations` bloqueia overrides de provedor/acoes em workspaces nao confiaveis.
- **Consequencias:** maior seguranca por padrao, exigindo configuracao global para `baseUrl` e `model` dos provedores.
- **Origem:** `package.json`, `CHANGELOG.md` v0.5.0, `README.md`.

### D-05: Node.js >=22 nos workflows de CI e Release

- **Contexto:** padronizacao do runtime de CI/CD.
- **Decisao:** configurar `node-version: ">=22"` em `ci.yml` e `release.yml`.
- **Consequencias:** alinhado ao uso de APIs nativas modernas (ex.: `fetch`, `node:assert/strict`).
- **Origem:** historico git (`1d4e490`).

## Notas da Equipe

_Espaço reservado para anotações manuais da equipe. A skill não altera esta seção._
