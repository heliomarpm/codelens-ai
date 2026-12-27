# PRD Retroativo: CodeLens AI

> Atualizado em: 2026-12-26

## Problema e Proposta de Valor

- Problema atendido: alternar entre codigo e chat de IA para tarefas recorrentes (refatorar, documentar, testar, revisar) e redigir mensagens de commit consistentes exige atrito manual.
- Proposta de valor: colocar acoes de IA diretamente acima de funcoes/classes e no Source Control do VS Code, aceitando tanto GitHub Copilot quanto chaves proprias ou Ollama local, sem coletar telemetria (inferido de `README.md` e `package.json`).

## Personas e Usuarios (inferido)

- Desenvolvedor que usa VS Code (ou fork compativel) com GitHub Copilot e quer acoes rapidas inline e `@codelens` no chat.
- Desenvolvedor ou equipe sem Copilot (ou com politica de privacidade restrita) que prefere chaves proprias de API ou Ollama local.

## Funcionalidades Mapeadas

| ID   | Funcionalidade                                                                                             | Status       | Origem                                                  |
| :--- | :--------------------------------------------------------------------------------------------------------- | :----------- | :------------------------------------------------------ |
| F-01 | CodeLens inline (Refatorar, Otimizar, Clean Code, Documentar, Testes, Mais...)                             | Implementada | `package.json`, `src/extension.ts`, `README.md`         |
| F-02 | Menu `Mais...` (Explicar, Revisar, Reforçar, Seguranca, Tipar/Modernizar, Dividir metodo, Instrucao livre) | Implementada | `package.json` (`codelens-ai.actions`)                  |
| F-03 | Participante de chat `@codelens` com aplicacao no codigo e explicacao                                      | Implementada | `package.json` (`chatParticipants`), `src/extension.ts` |
| F-04 | Suporte a provedores por API (Anthropic, OpenAI, Gemini, DeepSeek, Ollama, Custom)                         | Implementada | `src/providers.ts`, `package.json`                      |
| F-05 | Geracao de mensagem de commit Conventional Commits com emoji opcional e breaking change                    | Implementada | `src/commit.ts`, `package.json`, `CHANGELOG.md`         |
| F-06 | Botao e menus de commit no Source Control (`scm/inputBox`, `scm/title`, `scm/resourceGroup/context`)       | Implementada | `package.json` (`menus`), `CHANGELOG.md` v0.6.1         |
| F-07 | Instrucoes de commit por projeto (`.codelens-ai/commit.md`) e por configuracao                             | Implementada | `package.json`, `README.md`                             |
| F-08 | Ocultar acao `Testes` em arquivos/simbolos de teste (`hideInTests`, `testFilePatterns`)                    | Implementada | `package.json`, `src/text.ts`                           |
| F-09 | Overrides de provedor/modelo por acao (`actionOverrides`) e por commit (`commit.provider`/`model`)         | Implementada | `package.json`, `CHANGELOG.md` v0.5.1 / v0.6.0          |

## Fora de Escopo Observado

- Telemetria e coleta de dados (`README.md`).
- Commit ou push automatico: a extensao apenas preenche o campo de mensagem do Source Control (`README.md`).
- Em modo sem chat (API direta), a acao `Testes` gera o arquivo ao lado sem explorar o projeto inteiro nem executar a suite (`README.md`).

## Metricas de Sucesso

- Numero de instalacoes (VS Code Marketplace / Open VSX).

## Perguntas Abertas

- Publicacao automatica (`PUBLISH_MARKETPLACE` e `PUBLISH_OPENVSX`) mantida **desabilitada por enquanto** (decisao confirmada em 2026-12-26).
- Testes de integracao automatizados com host real do VS Code: manter Vitest como suite principal rapida e planejar um smoke test com `@vscode/test-cli` (decisao confirmada em 2026-12-26).

## Notas da Equipe

_Espaço reservado para anotações manuais da equipe. A skill não altera esta seção._
