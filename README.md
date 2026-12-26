# CodeLens AI

CodeLens acima de funções, métodos e classes: **Refatorar · Robustecer · Clean Code · Documentar · Testes**.
Tudo é aplicado direto no código. Cada ação escolhe se passa pelo chat ou não (`via`).

## Requisitos
- VS Code 1.95 ou superior (ou um fork compatível). **GitHub Copilot é opcional**: sem ele, use um provedor por API.
- Uma extensão da linguagem que forneça *document symbols* (ex.: C# Dev Kit para C#, PHP IntelliSense/Intelephense para PHP).
- Linguagens no CodeLens por padrão: C#, TypeScript/JavaScript (e React), PHP, Python, Java, Go, Rust, Vue, Kotlin, Swift, Dart, C e C++
  (`codelensAi.languages`). A documentação (Documentar) reconhece `/** */`, `///` e docstrings de Python.

**TypeScript/JavaScript:** os botões também aparecem nos métodos de objetos (`export const To = { método() {} }`),
em funções de constantes (`const f = () => {}`) e em funções-propriedade (`foo: () => {}`).
Para ter os botões no próprio objeto (como numa classe), inclua `"Object"` em `codelensAi.symbolKinds`.

## Privacidade e telemetria
- A extensão **não coleta telemetria**.
- Com o provedor **Copilot**, os trechos seguem as regras do GitHub Copilot. Com um provedor **por API**, o trecho selecionado
  (e o seu prompt) é enviado ao provedor escolhido. O **Ollama** mantém tudo na sua máquina.
- Chaves de API ficam no cofre seguro do VS Code (`SecretStorage`) e só são enviadas ao endereço do próprio provedor (HTTPS, ou
  `localhost`). Se o código for do trabalho, confira a política da sua empresa antes de usar provedores externos.

## Instalação local (.vsix)
Extensões › menu `⋯` › **Install from VSIX…**, ou `code --install-extension codelens-ai-<versão>.vsix`.
Versões novas atualizam a instalação existente.

## Ações
Na linha: **Refatorar · Robustecer · Clean Code · Documentar · Testes · Mais…**
Em **Mais…**: Explicar, Revisar, Otimizar, Segurança, Tipar/Modernizar, Dividir método e Instrução livre
(abre uma caixa de texto; o prompt usa a variável `{{input}}`). Qualquer ação com `"more": true` vai para essa lista.

**Em código de teste** (arquivos que casam com `codelensAi.testFilePatterns`, métodos com `[Fact]`, `#[Test]`, `@test`
ou nomes como `testFoo`/`FooTest`), a ação **Testes** não aparece. Use `"hideInTests": true` em qualquer outra ação para o
mesmo efeito. O comando por teclado (**Escolher ação para o símbolo atual**) continua listando tudo.

## Provedores de IA
`codelensAi.provider` (comando **CodeLens AI: Escolher provedor de IA**, global ou por workspace):

| Provedor | Chave | Observação |
|---|---|---|
| **GitHub Copilot** (padrão) | não | `via: chat` usa o modelo do chat e explica no chat |
| Anthropic | sim | API própria (Messages) |
| OpenAI, Gemini API, DeepSeek | sim | protocolo compatível com OpenAI |
| Ollama (local) | não | o código não sai da máquina; tempo limite maior |
| Outro | opcional | OpenRouter, LM Studio, Azure… (`codelensAi.providers.custom`) |

- **Chaves:** comando **Definir chave de API**. Ficam no cofre do VS Code, nunca no `settings.json`.
- **Modelos:** **Escolher modelo** lista os modelos do próprio provedor (nenhum nome fixo, porque mudam rápido) ou aceita digitação.
- **Sem chat, tudo é direto.** A mudança é aplicada no código e a explicação vai para o painel *Output › CodeLens AI · Explicações*
  (`codelensAi.explanationTarget`: `output` | `markdown` | `off`). A barra de status mostra o provedor ativo.
- **Explicar/Revisar** viram respostas no painel de explicações. **Testes** gera o arquivo de testes ao lado, sem ver o projeto
  nem rodar a suíte (use o Copilot em modo Agent para o fluxo completo).
- **Respostas cortadas** pelo limite de tokens não são aplicadas (`codelensAi.maxTokens`).
- **Privacidade:** com provedor por API, o trecho de código vai para esse provedor. Só HTTPS (ou localhost).
  Endereço e modelo dos provedores só valem nas configurações de usuário, nunca vindos de um projeto.

## Exemplos de configuração (settings.json)

Os nomes de modelo mudam rápido, então os exemplos usam `NOME-DO-MODELO`. Para ver os nomes reais, rode
**CodeLens AI: Escolher modelo**: ele lista os modelos do provedor e grava a escolha por você.

**1. Trocar tudo para outro provedor** (ex.: DeepSeek). Antes, rode **Definir chave de API**.
```json
"codelensAi.provider": "deepseek",
"codelensAi.providers": { "deepseek": { "model": "NOME-DO-MODELO" } }
```

**2. Modelo local com Ollama** (sem chave; use o nome que aparece em `ollama list`)
```json
"codelensAi.provider": "ollama",
"codelensAi.providers": { "ollama": { "model": "NOME-DO-MODELO-BAIXADO" } }
```

**3. Outro serviço compatível** (ex.: OpenRouter, LM Studio, Azure). A chave é opcional (**Definir chave de API › Outro**).
```json
"codelensAi.provider": "custom",
"codelensAi.providers": {
  "custom": { "baseUrl": "https://openrouter.ai/api/v1", "protocol": "openai", "model": "NOME-DO-MODELO" }
}
```

**4. Copilot como padrão, mas um modelo diferente em algumas ações** (`actionOverrides`, pelo id da ação)
```json
"codelensAi.provider": "copilot",
"codelensAi.actionOverrides": {
  "doc":      { "provider": "deepseek",  "model": "NOME-DO-MODELO" },
  "refactor": { "provider": "anthropic", "model": "NOME-DO-MODELO" }
}
```
Aqui Documentar e Refatorar rodam direto por API (sem chat); as demais continuam no Copilot.

**5. Só trocar o modelo de uma ação que usa o Copilot** (apenas ações diretas, como Documentar)
```json
"codelensAi.actionOverrides": { "doc": { "model": "ID-DO-MODELO-DO-COPILOT" } }
```
O ID aparece em **Escolher modelo** (com o provedor em Copilot). Ações via chat sempre usam o modelo selecionado no chat.

**6. Um provedor por projeto:** coloque `"codelensAi.provider"` no `.vscode/settings.json` do workspace
(ou use **Escolher provedor de IA › Só neste workspace**). Endereço e modelo de cada provedor ficam sempre nas
configurações de usuário.

Ids das ações: `refactor`, `harden`, `clean`, `doc`, `test`, `explain`, `review`, `optimize`, `security`, `modernize`, `split`, `custom`.

## Como funciona (provedor Copilot)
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
npm test
npx @vscode/vsce package
```
