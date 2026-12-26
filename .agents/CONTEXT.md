# Contexto do Projeto: CodeLens AI

> Atualizado em: 2026-12-26

## Proposito
Extensao para VS Code que exibe acoes de IA (CodeLens) acima de funcoes, metodos e classes e gera mensagens de commit no padrao Conventional Commits, com suporte a GitHub Copilot, provedores por API e Ollama local.

## Stack

| Componente | Tecnologia | Versao | Origem |
| :--- | :--- | :--- | :--- |
| Runtime alvo | VS Code Engine | `^1.95.0` | `package.json` (`engines.vscode`) |
| Runtime CI | Node.js | `>=22` | `.github/workflows/ci.yml`, `.github/workflows/release.yml` |
| Linguagem | TypeScript | `^5.4.0` | `package.json` (`devDependencies`) |
| Tipos | `@types/node`, `@types/vscode` | `^20.19.43`, `^1.95.0` | `package.json` (`devDependencies`) |
| Testes | `node:assert/strict` (Node.js nativo) | n/d | `tests/*.test.ts`, `package.json` (`scripts.test`) |
| Empacotamento | `@vscode/vsce` | via `npx --yes` | `.github/workflows/ci.yml`, `package.json` (`scripts.package`) |

## Comandos

| Acao | Comando | Origem |
| :--- | :--- | :--- |
| Instalar dependencias | `npm ci` | `.github/workflows/ci.yml` |
| Compilar extensao (`src/` -> `out/`) | `npm run compile` | `package.json` (`scripts.compile`) |
| Watch de compilacao | `npm run watch` | `package.json` (`scripts.watch`) |
| Compilar e rodar testes | `npm run test` | `package.json` (`scripts.test`) |
| Empacotar `.vsix` | `npm run package` | `package.json` (`scripts.package`) |
| Pre-publicacao | `npm run vscode:prepublish` | `package.json` (`scripts.vscode:prepublish`) |

## Topologia de pastas

```text
.
├── .github/workflows/   # Pipelines CI e Release (GitHub Actions)
├── assets/              # Icones e logo da extensao
├── src/
│   ├── extension.ts     # Ponto de entrada, comandos, CodeLens e chat @codelens
│   ├── providers.ts     # Adaptadores HTTP para provedores de IA por API e Ollama
│   ├── commit.ts        # Prompt, parsing JSON, renderizacao e filtros de diff de commit
│   └── text.ts          # Helpers de manipulacao de texto, docblocks e deteccao de simbolos
├── tests/
│   ├── commit.test.ts   # Testes unitarios de src/commit.ts
│   ├── providers.test.ts # Testes unitarios de src/providers.ts
│   └── text.test.ts     # Testes unitarios de src/text.ts
├── tsconfig.json        # Compilacao de producao (src/ -> out/)
├── tsconfig.test.json   # Compilacao de testes (src/ + tests/ -> out-test/)
└── package.json         # Manifesto da extensao, configuracoes, comandos e menus
```

## Indice da documentacao

| Documento | Conteudo |
| :--- | :--- |
| [AGENTS.md](./AGENTS.md) | Regras obrigatorias e restricoes para assistentes de IA |
| [ARCHITECTURE.md](./ARCHITECTURE.md) | Estilo arquitetural, modulos, fluxo principal e riscos |
| [PRD.md](./PRD.md) | Produto retroativo, funcionalidades e perguntas abertas |
| [GUIDELINE.md](./GUIDELINE.md) | Padroes de codigo, commits e dependencias |
| [TESTING.md](./TESTING.md) | Estrategia de testes, execucao e lacunas |
| [OPERATIONS.md](./OPERATIONS.md) | CI/CD, variaveis de publicacao e empacotamento |
| [DECISIONS.md](./DECISIONS.md) | Decisoes tecnicas inferidas do historico e da estrutura |
| [TASKS.md](./TASKS.md) | Backlog de debitos e lacunas identificados |

## Notas da Equipe

_Espaço reservado para anotações manuais da equipe. A skill não altera esta seção._
