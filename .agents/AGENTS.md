# Diretrizes para Assistentes de IA

> Atualizado em: 2026-12-26

## Regras obrigatorias

1. Mantenha `strict: true` sem `any` e respeite o alvo `ES2022` / `commonjs`. (Origem: `tsconfig.json`)
2. Mantenha o codigo de producao exclusivamente em `src/` e os testes em `tests/`. (Origem: `tsconfig.json`, `tsconfig.test.json`)
3. Valide URLs de provedores externos: permita apenas HTTPS ou HTTP em `localhost`. (Origem: `src/providers.ts`, `README.md`)
4. Armazene chaves de API somente via `SecretStorage` do VS Code, nunca em `settings.json` ou codigo. (Origem: `README.md`, `package.json`)
5. Mantenha configuracoes restritas em `untrustedWorkspaces.restrictedConfigurations` ao adicionar novas configs sensiveis de provedor ou acao. (Origem: `package.json`)
6. Siga Conventional Commits no formato `tipo(escopo): descricao` conforme historico em [GUIDELINE.md](./GUIDELINE.md).

## Restricoes (o que nao fazer)

- Nao altere `out/` ou `out-test/` manualmente; sao diretorios gerados e ignorados em `.gitignore`.
- Nao commite `*.vsix`, chaves de API ou segredos.
- Nao adicione dependencias de runtime sem justificativa; a extensao nao possui `dependencies` em `package.json`.
- Nao remova a compatibilidade com forks do VS Code sem APIs de chat/Copilot. (Origem: `CHANGELOG.md` v0.5.2)

## Skills aplicaveis

Stack detectada: TypeScript, Node.js. Skills uteis presentes no ambiente: `sk-tech-typescript`, `sk-tech-nodejs`, `sk-testing`, `sk-security`, `sk-git`.

## Antes de concluir uma tarefa

Execute `npm run test` (compila `src/`, compila `tests/` via `tsconfig.test.json` e roda as tres suites em `out-test/tests/`). Detalhes em [CONTEXT.md](./CONTEXT.md) e [TESTING.md](./TESTING.md).

## Notas da Equipe

_Espaço reservado para anotações manuais da equipe. A skill não altera esta seção._
