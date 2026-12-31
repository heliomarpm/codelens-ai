# 📑 Changelog

Todas as alterações notáveis neste projeto serão documentadas neste arquivo.

O formato é baseado no [Keep a Changelog](https://keepachangelog.com/pt-BR/1.1.0/) e este projeto adere ao [Semantic Versioning](https://semver.org/lang/pt-BR/).


## [1.4.3](https://github.com/heliomarpm/codelens-ai/compare/v1.4.2...v1.4.3) (2026-12-31)


### Bug Fixes

* **package:** 🛠️ remover palavras-chave desatualizadas ([45d5613](https://github.com/heliomarpm/codelens-ai/commit/45d56134b762cc5c9fddd75dec48b6db1efd7ee3))

## [1.4.1](https://github.com/heliomarpm/codelens-ai/compare/v1.4.0...v1.4.1) (2026-12-31)


### Reverts

* manter links do repositório codelens-ai por enquanto ([9350972](https://github.com/heliomarpm/codelens-ai/commit/93509728bb3ba9d309c2d04421a5f79800bf2976))

# [1.4.0](https://github.com/heliomarpm/codelens-ai/compare/v1.3.0...v1.4.0) (2026-12-31)


### Features

* **workflow:** ✨ otimizar empacotamento release ([9371748](https://github.com/heliomarpm/codelens-ai/commit/93717488afe3d2122a4a6bf7f76affbc16b8fa2c))

# [1.3.0](https://github.com/heliomarpm/codelens-ai/compare/v1.2.0...v1.3.0) (2026-12-30)


### Features

* ✨ adicionar provedores: groq, openrouter, cerebras, codestral, mistral ([a689454](https://github.com/heliomarpm/codelens-ai/commit/a689454a454c3a96aaf517c0db1d0e2bd2ee3e06))
* 📝 adicionar histórico de commits ([2b801f3](https://github.com/heliomarpm/codelens-ai/commit/2b801f3a3338a8916c945fb0654ceeb4e3e0c5e2))
* **config:** ✨ adiciona suporte a múltiplos provedores e modo de fallback ([735aa87](https://github.com/heliomarpm/codelens-ai/commit/735aa8758befa3352febd3c6403f26b435f1b3d5))
* **diagnostics:** ✨ adicionar ações de diagnóstico ([a0c20e4](https://github.com/heliomarpm/codelens-ai/commit/a0c20e40aae165c6a6558f2708b8d22af4c6fc4f))
* **tests:** ✨ detectar framework, ler imports e atualizar arquivo de teste existente ([56c4e39](https://github.com/heliomarpm/codelens-ai/commit/56c4e39812687cc07cf98f685c6d7dd4f8592500))
* **tests:** ✨ validar e reparar testes gerados automaticamente ([f8dc315](https://github.com/heliomarpm/codelens-ai/commit/f8dc3157788ac279a581db4bc721b5870df33732))
* **utils:** ✨ adiciona novos provedores de IA e suporte a esforço de raciocínio ([e06de36](https://github.com/heliomarpm/codelens-ai/commit/e06de367da5ef3867abb04683990cabbad12ff21))

# [1.2.0](https://github.com/heliomarpm/codelens-ai/compare/v1.1.0...v1.2.0) (2026-12-27)

### Features

- **pr:** ✨ adicionar comando e serviço de geração de descrição de Pull Request ([881c7dd](https://github.com/heliomarpm/codelens-ai/commit/881c7dda5ec8bad4afbc52ca74a272ed0aa9f10e))

# [1.1.0](https://github.com/heliomarpm/codelens-ai/compare/v1.0.0...v1.1.0) (2026-12-27)

### Features

- **core:** ✨ adicionar suporte a fallback automático de provedores de IA ([2afbe03](https://github.com/heliomarpm/codelens-ai/commit/2afbe038bb462e06f5efcd7b8470c565aa88a50e))

# 1.0.0 (2026-12-27)

### Bug Fixes

- **commit:** 🐛 alinhar subjectRule no imperativo e escapar crases no COMMIT_TEMPLATE ([618a071](https://github.com/heliomarpm/codelens-ai/commit/618a071b46f739170d51f9e79f1beea2ab612220))
- **commit:** 🐛 substituir classe de caracteres em EMOJI_RE por alternância ([e5a7060](https://github.com/heliomarpm/codelens-ai/commit/e5a7060fea0af6ba44a399d9d9e625a14092c0c4))
- **extension:** 🐛 corrigir caminhos dos ícones do CodeLens nos temas claro e escuro ([4ae6107](https://github.com/heliomarpm/codelens-ai/commit/4ae6107b84990209f2405a9c7bd8ca0b9788a062))
- **release:** 🐛 corrigir versão da aplicação no package.json ([002034a](https://github.com/heliomarpm/codelens-ai/commit/002034aafcd90564de7965856e5c435dcaef573b))

### Code Refactoring

- ♻️ renomear extensão de clean-lens para codelensAi ([af5ba5b](https://github.com/heliomarpm/codelens-ai/commit/af5ba5b9c5ff6f6bf3cc94697431d6f872cb6a82))

### Features

- ✨ adicionar motor de CodeLens com IA ([823bc57](https://github.com/heliomarpm/codelens-ai/commit/823bc57d5917027a73e4f56e026990f0683481e8))
- ✨ adicionar suporte a provedores de IA por API e novos CodeLens ([55a08a8](https://github.com/heliomarpm/codelens-ai/commit/55a08a82d1f8bbf181cf95efbc6845cfbe405816))
- **build:** ✨ migrar ferramenta de build e adicionar linter/testes ([0611c96](https://github.com/heliomarpm/codelens-ai/commit/0611c967ab71a733ef7f70537eecdd930526703e))
- **ci:** 🚀 adicionar workflow de release semântico e ajustes no projeto ([701f45a](https://github.com/heliomarpm/codelens-ai/commit/701f45a659ca4047d942bac257c1987476487fc3))
- **codelens:** ✨ adicionar suporte a ações extras e entrada de usuário ([d37c6db](https://github.com/heliomarpm/codelens-ai/commit/d37c6db7ccd86c721eac73ea2354aee965379e1c))
- **commit:** ✨ adicionar suporte a geração de mensagens de commit baseadas em IA ([8854703](https://github.com/heliomarpm/codelens-ai/commit/88547034279601be3856bcaf116fc1720583fe39))
- **execution:** ✨ atualizar integração do Copilot ([003e0da](https://github.com/heliomarpm/codelens-ai/commit/003e0dadd48acdafa2d637cf32ecc5a732004156))
- **extension:** ✨ adicionar estado de carregamento e menus para geração de commits ([8bced79](https://github.com/heliomarpm/codelens-ai/commit/8bced790889cef614c946be20d2eae77edf08bc5))
- **extension:** ✨ adicionar suporte a cancelamento e novas tentativas na geração de commits ([a05d15f](https://github.com/heliomarpm/codelens-ai/commit/a05d15ff682cf66b0cc3174c1f9c558a3e5aa274))
- **extension:** ✨ ocultar ações de code lens em arquivos de teste ([75e43bb](https://github.com/heliomarpm/codelens-ai/commit/75e43bb3de0a322f77fca93b68689da2f3d26e49))
- **git:** ✨ atualizar lógica de commit e plano de commits ([2b261ff](https://github.com/heliomarpm/codelens-ai/commit/2b261ff8f95884278fd17cb28eda43b09fbd6ef6))
- **model:** ✨ permitir seleção interativa de modelo em ações diretas ([820ae97](https://github.com/heliomarpm/codelens-ai/commit/820ae97c498130cfd85c255cdd71844d91b1f662))
- **providers:** ✨ atualizar utilitário de provedores ([c4f6caa](https://github.com/heliomarpm/codelens-ai/commit/c4f6caaa7fa23b517ea24e3fb2ccfdf9f343b202))
- **scm:** ✨ adicionar opções para gerar commit no menu do Source Control ([80d0d67](https://github.com/heliomarpm/codelens-ai/commit/80d0d678fa43be2074a4fde69d25e2cb47b3a612))
- **templates:** ✨ adicionar templates de issues e configuração do GitHub ([2810e45](https://github.com/heliomarpm/codelens-ai/commit/2810e4593fcdc822d7169ceb95889cc42209bf0d))

### BREAKING CHANGES

- comandos e configurações `cleanLens.*` foram renomeados para `codelensAi.*`

## 0.2.0

- Mensagens de commit: botão ✨ no campo de mensagem do Source Control e comando "Gerar mensagem de commit", a partir dos arquivos staged (ou das alterações não preparadas, com confirmação).
- Padrão Conventional Commits com escopo, corpo opcional, detecção de breaking change (`!` e rodapé `BREAKING CHANGE:`), emoji opcional (liga/desliga que prevalece sobre as instruções) e idioma configurável (português por padrão).
- Instruções personalizadas por configuração e por arquivo do projeto (`.codelensAi/commit.md`); provedor e modelo próprios para commits.
- Descrição e README reescritos.
- "Gerar mensagem de commit" também no menu `...` dos grupos Changes e Staged Changes e do título do Source Control, para quando o botão do campo de mensagem estiver ocupado (ex.: pelo Copilot). Pelo grupo Changes, usa direto as alterações não preparadas.

## 0.1.8

- CodeLens em objetos literais e funções em constantes (TypeScript/JavaScript): métodos de `export const X = { método() {} }`, `const f = () => {}` e `foo: () => {}`. Opção `Object` em `symbolKinds` para também mostrar os botões no próprio objeto.

## 0.1.7

- Proteção para IDEs sem as APIs de chat/modelos do VS Code (forks sem Copilot): a extensão ativa normalmente, as ações "via chat" rodam direto e há aviso claro para escolher um provedor por API.
- Mais linguagens no CodeLens por padrão: Kotlin, Swift, Dart, C e C++.
- Metadados de publicação: `LICENSE`, `repository`, `bugs`, `homepage`, `author`; empacotamento sem atalhos (`vscode:prepublish`).
- Workflows do GitHub Actions (CI e release por tag, com publicação desligada até ser habilitada).

## 0.1.6

- `codelensAi.actionOverrides`: troca provedor e/ou modelo de uma ação pelo id, sem copiar a lista de ações.
- Ações diretas do Copilot aceitam `model` por ação.
- Exemplos de configuração no README.

## 0.1.5

- Provedores por API: Anthropic, OpenAI, Gemini API, DeepSeek, Ollama e "Outro" (compatível com OpenAI/Anthropic).
- Chaves no cofre do VS Code (`Definir chave de API`); lista de modelos vinda do próprio provedor.
- Sem chat, todas as ações rodam direto; explicação em `Output` (ou Markdown/desligada); Explicar e Revisar viram respostas no painel.
- Segurança: só HTTPS (ou localhost), respostas cortadas não são aplicadas, configuração de provedor só no nível do usuário.

## 0.1.4

- A ação Testes deixa de aparecer em classes e métodos de teste (`testFilePatterns`, atributos, nomes).

## 0.1.3

- Novas ações em "Mais…": Explicar, Revisar, Otimizar, Segurança, Tipar/Modernizar, Dividir método e Instrução livre.
- Ícone da extensão.

## 0.1.2

- Participante `@codelens`: ações via chat usam o modelo selecionado no chat, aplicam no código e explicam o que mudou.
- Testes passa pelo chat (modo Agent) para achar o arquivo de testes existente e rodar a suíte.
- Erros visíveis (em vez de fallback silencioso), log em `Output › CodeLens AI`, escolha de modelo e tratamento de cota do Copilot.
- Renomeada para CodeLens AI.

## 0.1.1

- Resultado aplicado direto no código (Ctrl+Z desfaz), modo diff opcional, Documentar substitui o docblock existente.
- Botões ancorados na linha da assinatura, depois do contador de referências, sem duplicatas.

## 0.1.0

- Primeira versão: CodeLens com Refatorar, Reforçar, Clean Code, Documentar e Testes enviando prompts ao chat.
