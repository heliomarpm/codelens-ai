# Estrategia e Convencoes de Testes

> Atualizado em: 2026-12-26

## Frameworks e Execucao

| Tipo | Framework | Comando | Origem |
| :--- | :--- | :--- | :--- |
| Unitarios | `node:assert/strict` (Node.js) | `npm run test` | `package.json` (`scripts.test`) |
| Compilacao de testes | TypeScript (`tsc`) | `tsc -p tsconfig.test.json` | `package.json`, `tsconfig.test.json` |
| Cobertura | nao verificado | n/d | n/d |

## Estrutura e Convencoes
- Localizacao: pasta `tests/` (`commit.test.ts`, `providers.test.ts`, `text.test.ts`).
- Compilacao: `tsconfig.test.json` estende `tsconfig.json` com `rootDir: "."` e `outDir: "out-test"`, preservando imports `../src/*`.
- Execucao direta via `node out-test/tests/<suite>.test.js`; cada arquivo imprime `<suite>.test: OK` em caso de sucesso.
- Dubles de teste: `src/providers.ts` aceita `FetchLike` injetado para simular respostas HTTP sem acesso a rede.

## Tipos de Teste e Cobertura
- `tests/text.test.ts`: docblocks PHP/JS/Python, indentacao, `extractCode`, `splitAnswer`, deteccao de simbolos de teste e declaracoes de funcao.
- `tests/providers.test.ts`: presets, validacao de URL, construcao/parse de requisicoes OpenAI/Anthropic, `listModels`, erros HTTP e `generate`.
- `tests/commit.test.ts`: parse JSON, normalizacao, renderizacao com/sem emoji, posicao do emoji, `breaking change`, `condenseDiff`, `wrapText` e `fallbackMessage`.

## Lacunas Identificadas
- `src/extension.ts` (integracao com API `vscode`, CodeLens, chat `@codelens`, `SecretStorage` e SCM) nao possui testes automatizados.
- Nao ha medicao automatizada de cobertura de codigo nem linter configurado no pipeline.

## Notas da Equipe

_Espaço reservado para anotações manuais da equipe. A skill não altera esta seção._
