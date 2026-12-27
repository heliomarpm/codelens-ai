# Diretrizes e Convencoes de Engenharia

> Atualizado em: 2026-12-26

## Nomenclatura e Organizacao

- Arquivos de codigo em `src/` usam nomes curtos em minusculas (`extension.ts`, `providers.ts`, `commit.ts`, `text.ts`).
- Arquivos de teste em `tests/` seguem `<modulo>.test.ts` (Origem: `tests/`).
- Configuracoes no `package.json` usam prefixo `codelens-ai.` e comandos usam `codelens-ai.<acao>` ou `codelens-ai.commit.<acao>`.

## Estrutura de Codigo

- Logica pura (manipulacao de texto, prompts, parse/render de commit e cliente HTTP) fica isolada em modulos sem import de `vscode` para permitir testes rapidos em Node.js puro. (Origem: `src/text.ts`, `src/commit.ts`, `src/providers.ts`)
- Tipagem estrita habilitada (`"strict": true`, `"target": "ES2022"`, `"module": "commonjs"`). (Origem: `tsconfig.json`)

## Tratamento de Erros e Logs

- Erros de provedores externos sao tipados com `ProviderError` e codigos especificos. (Origem: `src/providers.ts`, `tests/providers.test.ts`)
- Logs e explicacoes sem chat sao direcionados ao painel `Output` do VS Code (`CodeLens AI` / `CodeLens AI · Explicacoes`). (Origem: `CHANGELOG.md`, `README.md`)

## Git e Versionamento

- Padrao de commits observado no `git log`: Conventional Commits com escopo opcional e emoji apos dois pontos, em portugues (ex.: `feat(scm): ✨ adicionar opcoes para gerar commit no menu do Source Control`, `ci(workflow): 💚 atualizar versao do Node.js para 22 ou superior`).
- Tags de release seguem `v<versao>` e devem coincidir exatamente com `version` no `package.json`. (Origem: `.github/workflows/release.yml`)

## Linters e Formatacao

- Nao ha ESLint, Prettier ou `.editorconfig` configurados no repositorio; a verificacao estatica e feita pelo compilador TypeScript (`tsc -p ./` e `tsc -p tsconfig.test.json`).

## Politica de Dependencias

- A extensao nao possui `dependencies` de runtime em `package.json`, apenas `devDependencies` (`@types/node`, `@types/vscode`, `typescript`). Mantenha o pacote `.vsix` leve e prefira APIs nativas do Node.js e do VS Code.

## Notas da Equipe

_Espaço reservado para anotações manuais da equipe. A skill não altera esta seção._
