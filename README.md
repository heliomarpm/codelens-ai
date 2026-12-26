# CodeLens AI

**Ações de IA onde o código está:** botões acima de cada função, método e classe para refatorar, documentar, testar e revisar,
mais **mensagens de commit no padrão Conventional Commits** geradas a partir das suas alterações.

- **Botões no código (CodeLens):** Refatorar · Robustecer · Clean Code · Documentar · Testes · Mais… (Explicar, Revisar,
  Otimizar, Segurança, Tipar/Modernizar, Dividir método e Instrução livre). O resultado é aplicado direto no arquivo (Ctrl+Z desfaz).
- **Mensagem de commit com um clique:** botão ✨ no campo de mensagem do Source Control, com emoji opcional, detecção de
  breaking change e instruções por projeto.
- **A IA que você já tem:** GitHub Copilot ou a sua própria chave de API (Anthropic, OpenAI, Gemini, DeepSeek) ou modelo local (Ollama).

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

## Mensagens de commit

Onde encontrar **CodeLens AI: Gerar mensagem de commit** no Source Control:

- no menu `...` (More Actions) do cabeçalho do grupo **Changes** ou **Staged Changes** (também no clique direito do cabeçalho);
- no menu `...` (More Actions) do título do Source Control;
- no botão ✨ do campo de mensagem (só aparece se o espaço não estiver ocupado pelo botão de outra extensão, como o do Copilot);
- na paleta de comandos.

Usa os arquivos *staged*; se nada estiver preparado, oferece usar as alterações não preparadas. Pelo grupo **Changes**, usa direto as
alterações não preparadas. O texto vai para o campo de
mensagem, e você revisa antes de commitar. Nada é commitado ou enviado (push) pela extensão.

```txt
feat(auth): ✨ adiciona login com token de acesso

fix(api)!: 💥 remove o campo legado "cpf" da resposta

BREAKING CHANGE: o campo "cpf" foi removido; use "documento".
```

- **Padrão:** `tipo(escopo): assunto`, com corpo opcional e rodapé. O tipo e `BREAKING CHANGE:` ficam em inglês; o resto, no idioma
  de `codelensAi.commit.language` (`pt-BR` por padrão, `en` ou `auto`, que copia o idioma dos últimos commits).
- **Breaking change:** detectada pelo modelo (API pública removida/renomeada, assinatura alterada, configuração removida,
  migração destrutiva). A mensagem recebe o `!` e o rodapé `BREAKING CHANGE:`.
- **Emoji:** `codelensAi.commit.useEmoji` liga/desliga e **prevalece sobre as instruções**. Por padrão o emoji vem depois dos dois
  pontos (`feat: ✨ …`), o que mantém commitlint e semantic-release funcionando. `emojiPosition: "beforeType"` usa o estilo gitmoji.
- **Instruções:** `codelensAi.commit.instructions` (texto) e o arquivo `.codelens-ai/commit.md` do repositório (para a equipe toda;
  comando **Criar/abrir instruções de commit do projeto**). Elas somam-se às regras do padrão.
- **Provedor próprio:** `codelensAi.commit.provider` e `commit.model` permitem usar um modelo mais barato só para commits.
- **O que é enviado ao modelo:** resumo e diff dos arquivos (com limite de tamanho; lockfiles, binários e arquivos gerados ficam
  de fora), nome da branch e os últimos 10 assuntos de commit. Com provedor por API, isso vai para o provedor escolhido.

## Provedores de IA

`codelensAi.provider` (comando **CodeLens AI: Escolher provedor de IA**, global ou por workspace):

| Provedor | Chave | Observação |
| --- | --- | --- |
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

```bash
npm install
npm run compile
npm test
npx @vscode/vsce package
```
