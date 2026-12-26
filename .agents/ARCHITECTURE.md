# Arquitetura do Sistema: CodeLens AI

> Atualizado em: 2026-12-26

## Estilo Arquitetural
- Estilo: Modular enxuto (extensao VS Code sem framework externo).
- Justificativa observada: toda a logica esta dividida em 4 modulos em `src/`, sendo 3 deles (`text.ts`, `providers.ts`, `commit.ts`) puramente desacoplados da API `vscode` para permitir testes unitarios diretos em Node.js.

## Diagrama de Componentes
```mermaid
graph TD
    User["Desenvolvedor (VS Code / SCM)"] --> Ext["src/extension.ts (Entrypoint, CodeLens, Chat @codelens)"]
    Ext --> Text["src/text.ts (Docblocks, indentacao, simbolos)"]
    Ext --> Commit["src/commit.ts (Prompt, parse JSON, render Conventional Commits)"]
    Ext --> Prov["src/providers.ts (Adaptadores OpenAI/Anthropic/Ollama)"]
    Prov --> API["APIs Externas (Anthropic, OpenAI, Gemini, DeepSeek, Ollama, Custom)"]
    Ext --> Copilot["GitHub Copilot / VS Code Chat API (opcional)"]
```

## Fluxo Principal de Execucao
1. **Ativacao:** o VS Code carrega `./out/extension.js` em `onStartupFinished` (`package.json`).
2. **CodeLens:** para cada documento nas linguagens configuradas (`codelensAi.languages`), o provider usa *document symbols* e helpers de `src/text.ts` para posicionar acoes acima da linha de assinatura.
3. **Execucao da acao:**
   - Via chat (`@codelens`): envia o prompt ao chat do VS Code usando o modelo selecionado no chat.
   - Via direta (API ou Copilot direto): chama `src/providers.ts` (ou a API de modelos do VS Code), aplica a alteracao no buffer com `applyLineEdit`/`buildDocEdit` (ou mostra diff / novo arquivo) e registra explicacoes no canal `Output` ou Markdown.
4. **Mensagem de commit:** coleta arquivos *staged* (ou *unstaged* quando acionado pelo grupo Changes), filtra lockfiles/binarios e condensa o diff via `src/commit.ts`, chama o provedor configurado, valida o JSON retornado e preenche o campo de mensagem do Source Control sem commitar.

## Modulos e Responsabilidades

| Modulo | Responsabilidade | Dependencias Diretas |
| :--- | :--- | :--- |
| `src/extension.ts` | Entrypoint da extensao, registro de comandos, CodeLens, chat participant `@codelens`, `SecretStorage` e integracao com SCM | `vscode`, `src/text.ts`, `src/providers.ts`, `src/commit.ts` |
| `src/providers.ts` | Presets, validacao de `baseUrl` HTTPS/localhost, construcao/parse de requisicoes OpenAI e Anthropic, listagem de modelos e mapeamento de erros HTTP | nenhuma interna (usa `fetch` injetavel) |
| `src/commit.ts` | Prompt de commit, condensacao de diff, parse e normalizacao de JSON, renderizacao Conventional Commits com emoji e deteccao de breaking change | nenhuma interna |
| `src/text.ts` | Indentacao, dedent, extracao de blocos de codigo, deteccao de docblocks/docstrings e heuristica de simbolos de teste | nenhuma interna |

## Pontos de Extensao
- Novas acoes CodeLens podem ser adicionadas em `codelensAi.actions` no `settings.json` ou nos defaults de `package.json`.
- Overrides por acao via `codelensAi.actionOverrides` (`provider` e `model`).
- Novos provedores compativeis com OpenAI/Anthropic podem ser configurados via `codelensAi.providers.custom`.
- Instrucoes de commit da equipe via `.codelens-ai/commit.md` (lido apenas em workspaces confiaveis).

## Riscos Arquiteturais Observados
- A maior parte da orquestracao e da integracao com a API do VS Code concentra-se em `src/extension.ts`, dificultando testes automatizados sem harness do VS Code.
- A deteccao de simbolos depende de extensoes de linguagem externas fornecerem *document symbols* (`README.md`).

## Notas da Equipe

_Espaço reservado para anotações manuais da equipe. A skill não altera esta seção._
