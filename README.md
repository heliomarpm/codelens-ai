# CodeLens AI

CodeLens acima de funções, métodos e classes: **Refatorar · Robustecer · Clean Code · Documentar · Testes**.
Tudo é aplicado direto no código. Cada ação escolhe se passa pelo chat ou não (`via`).

## Ações
Na linha: **Refatorar · Robustecer · Clean Code · Documentar · Testes · Mais…**
Em **Mais…**: Explicar, Revisar, Otimizar, Segurança, Tipar/Modernizar, Dividir método e Instrução livre
(abre uma caixa de texto; o prompt usa a variável `{{input}}`). Qualquer ação com `"more": true` vai para essa lista.

**Em código de teste** (arquivos que casam com `codelensAi.testFilePatterns`, métodos com `[Fact]`, `#[Test]`, `@test`
ou nomes como `testFoo`/`FooTest`), a ação **Testes** não aparece. Use `"hideInTests": true` em qualquer outra ação para o
mesmo efeito. O comando por teclado (**Escolher ação para o símbolo atual**) continua listando tudo.

## Como funciona
- **Via chat** (padrão de Refatorar, Robustecer e Clean Code): o clique abre o chat do Copilot com `@codelens` já enviado.
  Usa o **modelo selecionado no chat**, aplica a mudança no arquivo e escreve ali a explicação do que mudou.
- **Direta** (padrão de Documentar): sem abrir o chat. Substitui o docblock existente (ou cria um) acima da assinatura;
  em Python mexe na docstring do corpo.
- **Testes** (`type: "chat"`): envia o prompt ao chat no modo em que ele estiver. Em **Agent**, o Copilot procura o arquivo de
  testes existente, adiciona os testes nele e executa a suíte. Em modo Ask, só gera o código.
- `Ctrl+Z` desfaz. Se o arquivo mudar durante a geração, nada é aplicado.

## Configuração
- `codelensAi.applyMode`: `apply` (padrão) ou `diff` (mostra o diff e pergunta).
- `codelensAi.actions`: adicione/edite ações. Variáveis: `{{code}}`, `{{language}}`, `{{file}}`, `{{name}}`.
  `type`: `replace` | `doc` | `newFile` | `chat`. `via`: `chat` | `direct`.
- `codelensAi.modelId`: modelo das ações diretas (comando **CodeLens AI: Escolher modelo**). Vazio = último modelo usado no chat;
  sem histórico, a primeira ação direta pergunta qual usar e grava a escolha. Se o modelo estourar a cota do Copilot, o erro oferece
  trocar de modelo e repete a ação.
- `codelensAi.languages`, `symbolKinds`, `minLines`, `chatCommand`, `fallbackToChat` (padrão desligado: em caso de falha mostra o erro, com opções, e registra no painel Output › CodeLens AI).

Requer GitHub Copilot e uma extensão de linguagem que forneça *document symbols* (ex.: C# Dev Kit para C#).
Configurações antigas `cleanLens.*` são migradas na primeira execução. Depois você pode apagá-las do `settings.json`.

## Desenvolvimento
```
npm install
npm run compile
node out/text.test.js
npx @vscode/vsce package
```
