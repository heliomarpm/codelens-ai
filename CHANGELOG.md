# Changelog

## 0.6.1

- "Gerar mensagem de commit" também no menu `...` dos grupos Changes e Staged Changes e do título do Source Control, para quando o botão do campo de mensagem estiver ocupado (ex.: pelo Copilot). Pelo grupo Changes, usa direto as alterações não preparadas.

## 0.6.0

- Mensagens de commit: botão ✨ no campo de mensagem do Source Control e comando "Gerar mensagem de commit", a partir dos arquivos staged (ou das alterações não preparadas, com confirmação).
- Padrão Conventional Commits com escopo, corpo opcional, detecção de breaking change (`!` e rodapé `BREAKING CHANGE:`), emoji opcional (liga/desliga que prevalece sobre as instruções) e idioma configurável (português por padrão).
- Instruções personalizadas por configuração e por arquivo do projeto (`.codelens-ai/commit.md`); provedor e modelo próprios para commits.
- Descrição e README reescritos.

## 0.5.3

- CodeLens em objetos literais e funções em constantes (TypeScript/JavaScript): métodos de `export const X = { método() {} }`, `const f = () => {}` e `foo: () => {}`. Opção `Object` em `symbolKinds` para também mostrar os botões no próprio objeto.

## 0.5.2

- Proteção para IDEs sem as APIs de chat/modelos do VS Code (forks sem Copilot): a extensão ativa normalmente, as ações "via chat" rodam direto e há aviso claro para escolher um provedor por API.
- Mais linguagens no CodeLens por padrão: Kotlin, Swift, Dart, C e C++.
- Metadados de publicação: `LICENSE`, `repository`, `bugs`, `homepage`, `author`; empacotamento sem atalhos (`vscode:prepublish`).
- Workflows do GitHub Actions (CI e release por tag, com publicação desligada até ser habilitada).

## 0.5.1

- `codelensAi.actionOverrides`: troca provedor e/ou modelo de uma ação pelo id, sem copiar a lista de ações.
- Ações diretas do Copilot aceitam `model` por ação.
- Exemplos de configuração no README.

## 0.5.0

- Provedores por API: Anthropic, OpenAI, Gemini API, DeepSeek, Ollama e "Outro" (compatível com OpenAI/Anthropic).
- Chaves no cofre do VS Code (`Definir chave de API`); lista de modelos vinda do próprio provedor.
- Sem chat, todas as ações rodam direto; explicação em `Output` (ou Markdown/desligada); Explicar e Revisar viram respostas no painel.
- Segurança: só HTTPS (ou localhost), respostas cortadas não são aplicadas, configuração de provedor só no nível do usuário.

## 0.4.1

- A ação Testes deixa de aparecer em classes e métodos de teste (`testFilePatterns`, atributos, nomes).

## 0.4.0

- Novas ações em "Mais…": Explicar, Revisar, Otimizar, Segurança, Tipar/Modernizar, Dividir método e Instrução livre.
- Ícone da extensão.

## 0.3.x

- Participante `@codelens`: ações via chat usam o modelo selecionado no chat, aplicam no código e explicam o que mudou.
- Testes passa pelo chat (modo Agent) para achar o arquivo de testes existente e rodar a suíte.
- Erros visíveis (em vez de fallback silencioso), log em `Output › CodeLens AI`, escolha de modelo e tratamento de cota do Copilot.
- Renomeada para CodeLens AI.

## 0.2.0

- Resultado aplicado direto no código (Ctrl+Z desfaz), modo diff opcional, Documentar substitui o docblock existente.
- Botões ancorados na linha da assinatura, depois do contador de referências, sem duplicatas.

## 0.1.0

- Primeira versão: CodeLens com Refatorar, Robustecer, Clean Code, Documentar e Testes enviando prompts ao chat.
