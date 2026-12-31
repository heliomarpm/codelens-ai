<div id="top" align="center">
  <p>🇺🇸 <a href="README.md">English</a> | 🇧🇷 Português</p>

  <img src="https://raw.githubusercontent.com/heliomarpm/codelens-ia/main/assets/logo.png" alt="CodeLens IA" width="128" />
  <h1>
    CodeLens IA <a href="https://navto.me/heliomarpm" target="_blank"><img src="https://navto.me/assets/navigatetome-brand.png" width="32"/></a>
  </h1>

[![CodeFactor][url-codefactor-badge]][url-codefactor]
[![Test][url-test-badge]][url-test]
[![License][url-license-badge]][url-license]

</div>

## 📚 Sobre

**Ações de IA onde o código está:** opções acima de cada função, método e classe para refatorar, documentar, testar e revisar,
mais **mensagens de commit no padrão Conventional Commits** geradas a partir das suas alterações.

- **Botões no código (CodeLens):** Refatorar · Otimizar · Clean Code · Documentar · Testes · Mais… (Explicar, Revisar,
  Reforçar, Segurança, Tipar/Modernizar, Dividir método e Instrução livre). O resultado é aplicado direto no arquivo (Ctrl+Z desfaz).
- **Mensagem de commit com um clique:** botão ✨ no campo de mensagem do Source Control, com emoji opcional, detecção de
  breaking change e instruções por projeto.
- **A IA que você já tem:** GitHub Copilot ou a sua própria chave de API (Anthropic, OpenAI, Gemini, DeepSeek) ou modelo local (Ollama).

## Prévia

|                   Ações CodeLens na linha                    |                  Mensagens de commit no Source Control                  |
| :-----------------------------: | :---------------------------------------------------------------------: |
| ![Ações CodeLens na linha](https://raw.githubusercontent.com/heliomarpm/codelens-ia/main/assets/screenshot-codelens.png) | ![Mensagem de commit no Source Control](https://raw.githubusercontent.com/heliomarpm/codelens-ia/main/assets/screenshot-commit.png) |

## Início rápido

1. **Instale** a extensão (via `.vsix` ou Marketplace quando disponível).
2. **Escolha o provedor de IA** (opcional se você já usa GitHub Copilot): execute **CodeLens IA: Escolher provedor de IA** na paleta de comandos.
3. **Clique em qualquer ação** acima de uma função/classe — ou clique no botão **✨** no Source Control para gerar a mensagem de commit.

## Requisitos

- VS Code 1.95 ou superior (ou um fork compatível). **GitHub Copilot é opcional**: sem ele, use um provedor por API.
- Uma extensão da linguagem que forneça _document symbols_ (ex.: C# Dev Kit para C#, PHP IntelliSense/Intelephense para PHP).
- Linguagens no CodeLens por padrão: C#, TypeScript/JavaScript (e React), PHP, Python, Java, Go, Rust, Vue, Kotlin, Swift, Dart, C e C++
  (`codelensAi.languages`). A documentação (Documentar) reconhece `/** */`, `///` e docstrings de Python.

**TypeScript/JavaScript:** os botões também aparecem nos métodos de objetos (`export const To = { método() {} }`),
em funções de constantes (`const f = () => {}`) e em funções-propriedade (`foo: () => {}`).
Para ter os botões no próprio objeto (como numa classe), inclua `"Object"` em `codelensAi.symbolKinds`.

## Segurança, privacidade e telemetria

- **Armazenamento seguro de chaves de API:** as chaves são salvas exclusivamente no cofre criptografado do VS Code (**`SecretStorage`**), que usa o gerenciador de credenciais do sistema operacional (Windows Credential Manager, macOS Keychain ou Linux Secret Service/libsecret). Elas **nunca** são gravadas em `settings.json`, arquivos do workspace, logs ou código-fonte. Gerencie ou remova a qualquer momento com **CodeLens IA: Definir chave de API** e **CodeLens IA: Remover chave de API**.
- **Transporte apenas via HTTPS:** cada chave é enviada somente para a URL do próprio provedor por **HTTPS** (`http://` é permitido estritamente para `localhost` / loopback).
- **Proteção em workspaces não confiáveis:** configurações sensíveis (`provider`, `fallbackProvider`, `fallbackModel`, `actions`, `actionOverrides`, `commit.provider`, `commit.model`) são bloqueadas em workspaces não confiáveis. O endereço (`baseUrl`) e o `model` dos provedores são lidos apenas das configurações de usuário, nunca do repositório.
- **Sem commit acidental de segredos:** arquivos sensíveis como `.env` e chaves privadas nunca são incluídos automaticamente pelo `splitAll`.
- **Zero telemetria e zero dependências de runtime:** a extensão **não coleta telemetria** e não inclui pacotes de terceiros em tempo de execução.
- **Fluxo de dados por provedor:** com o **Copilot**, os trechos seguem as regras do GitHub Copilot. Com um provedor **por API**, o trecho selecionado (e o prompt) é enviado ao provedor escolhido. O **Ollama** mantém tudo na sua máquina. Se o código for do trabalho, confira a política da sua empresa antes de usar provedores externos.

## Instalação local (.vsix)

Extensões › menu `⋯` › **Install from VSIX…**, ou `code --install-extension codelensAi-<versão>.vsix`.
Versões novas atualizam a instalação existente.

## Ações

Na linha: **Refatorar · Otimizar · Clean Code · Documentar · Testes · Mais…**
Em **Mais…**: Explicar, Revisar, Reforçar, Segurança, Tipar/Modernizar, Dividir método e Instrução livre
(abre uma caixa de texto; o prompt usa a variável `{{input}}`). Qualquer ação com `"more": true` vai para essa lista.

| Ação (ID)                          | Onde     | Para que serve                                                                       | Por que / quando usar                                                                                |
| ---------------------------------- | -------- | ------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------- |
| **Refatorar** (`refactor`)         | Na linha | Reorganiza a estrutura do código sem alterar o comportamento externo                 | Quando a função funciona, mas está difícil de ler, duplicada ou muito acoplada; melhora a manutenção |
| **Otimizar** (`optimize`)          | Na linha | Melhora eficiência de algoritmo, uso de memória ou trabalho redundante               | Ao identificar loops lentos, alocações desnecessárias ou cálculos/consultas repetidas                |
| **Clean Code** (`clean`)           | Na linha | Aplica boas práticas (nomes claros, blocos menores, retornos antecipados)            | Antes de abrir um PR ou ao limpar código legado verboso ou confuso                                   |
| **Documentar** (`doc`)             | Na linha | Gera ou atualiza comentários de documentação (`/** */`, `///`, docstrings Python)    | Em APIs públicas, assinaturas complexas ou projetos que dependem de IntelliSense/docs geradas        |
| **Testes** (`test`)                | Na linha | Gera testes unitários cobrindo casos principais e de borda                           | Logo após criar ou alterar lógica para evitar regressões e ampliar cobertura                         |
| **Explicar** (`explain`)           | Mais…    | Explica passo a passo o que o trecho selecionado faz                                 | Ao conhecer código novo no projeto ou entender lógica legada complexa                                |
| **Revisar** (`review`)             | Mais…    | Faz um code review rápido apontando bugs, code smells e melhorias                    | Antes de commitar ou enviar um PR para capturar problemas cedo                                       |
| **Reforçar** (`harden`)            | Mais…    | Adiciona validações, tratamento de erros e checagens de borda                        | Em funções que lidam com entradas externas, I/O, valores nulos ou caminhos de falha                  |
| **Segurança** (`security`)         | Mais…    | Revisa vulnerabilidades (injeção, falhas de auth, uso inseguro de dados)             | Em autenticação, handlers de API, parsers, SQL/arquivos ou fluxos com dados sensíveis                |
| **Tipar/Modernizar** (`modernize`) | Mais…    | Adiciona tipagem mais rígida e atualiza o código para recursos modernos da linguagem | Ao migrar código legado (ex.: JS → TS, sintaxe antiga) ou reforçar segurança de tipos                |
| **Dividir método** (`split`)       | Mais…    | Quebra uma função longa em funções auxiliares menores e coesas                       | Quando um método assume responsabilidades demais ou fica difícil de testar isoladamente              |
| **Instrução livre** (`custom`)     | Mais…    | Executa um prompt digitado por você (usando `{{input}}`) no símbolo selecionado      | Para tarefas pontuais não cobertas pelas ações padrão                                                |

**Em código de teste** (arquivos que casam com `codelensAi.testFilePatterns`, métodos com `[Fact]`, `#[Test]`, `@test`
ou nomes como `testFoo`/`FooTest`), a ação **Testes** não aparece. Use `"hideInTests": true` em qualquer outra ação para o
mesmo efeito. O comando por teclado (**Escolher ação para o símbolo atual**) continua listando tudo.

**Em erros e avisos (Quick Fix / 💡):** posicione o cursor em uma linha com diagnóstico `Error` ou `Warning` e abra o menu de ações rápidas para executar **CodeLens IA: Corrigir erro/aviso** (`codelensAi.diagnostic.fix`) ou **CodeLens IA: Explicar erro/aviso** (`codelensAi.diagnostic.explain`). Ambas enviam uma janela de contexto (`±10` linhas) e reaproveitam seu provedor ativo, fallback e `applyMode` (`apply` com `Ctrl+Z` ou `diff`).

## Mensagens de commit

Onde encontrar **CodeLens IA: Gerar mensagem de commit** no Source Control:

- no menu `...` (More Actions) do cabeçalho do grupo **Changes** ou **Staged Changes** (também no clique direito do cabeçalho);
- no menu `...` (More Actions) do título do Source Control;
- no botão ✨ do campo de mensagem (só aparece se o espaço não estiver ocupado pelo botão de outra extensão, como o do Copilot);
- na paleta de comandos.

Usa os arquivos _staged_; se nada estiver preparado, oferece usar as alterações não preparadas. Pelo grupo **Changes**, usa direto as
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
- **Emoji:** `codelensAi.commit.emoji` (`auto` | `on` | `off`, padrão `auto`) ativa emoji só se os últimos commits já usam, copiando a posição. A opção legada `codelensAi.commit.useEmoji` ainda é respeitada se estiver definida. Os modos `on` e `off` **prevalecem sobre as instruções**. Por padrão o emoji vem depois dos dois pontos (`feat: ✨ …`), o que mantém commitlint e semantic-release funcionando. `emojiPosition: "beforeType"` usa o estilo gitmoji.
- **Dividir em commits atômicos:** o comando **CodeLens IA: Dividir alterações pendentes em commits (revisar e criar)** (`codelensAi.commit.splitAll`) propõe vários commits atômicos em um plano Markdown editável. Revise, reordene, edite mensagens e clique em **Criar commits** no topo do arquivo (arquivos de segredo como `.env` e chaves nunca são incluídos automaticamente).
- **Descrição de Pull Request / Release Notes:** o comando **CodeLens IA: Gerar descrição de Pull Request / Release Notes** (`codelensAi.commit.prDescription`) compara uma branch ou tag base com `HEAD` (`git log --no-merges` + `git diff --stat`) e abre um rascunho em Markdown pronto para copiar (também disponível no menu `...` do Source Control).
- **Histórico de mensagens de commit:** as últimas 10 mensagens geradas por repositório ficam salvas localmente (`globalState`). Use **CodeLens IA: Restaurar mensagem de commit do histórico** (`codelensAi.commit.history`) no menu `...` do Source Control para restaurar uma sem fazer nova chamada de IA.
- **Instruções:** `codelensAi.commit.instructions` (texto) e o arquivo `.codelensAi/commit.md` do repositório (para a equipe toda;
  comando **Criar/abrir instruções de commit do projeto**). Elas somam-se às regras do padrão.
- **Provedor próprio:** `codelensAi.commit.provider` e `commit.model` permitem usar um modelo mais barato só para commits.
- **O que é enviado ao modelo:** resumo e diff dos arquivos (com limite de tamanho; lockfiles, binários e arquivos gerados ficam
  de fora), nome da branch e os últimos 10 assuntos de commit. Com provedor por API, isso vai para o provedor escolhido.

## Provedores de IA

`codelensAi.provider` (comando **CodeLens IA: Escolher provedor de IA**, global ou por workspace):

| Provedor (ID)                          | Chave    | Protocolo         | URL base padrão / Observação                                                 |
| -------------------------------------- | -------- | ----------------- | ---------------------------------------------------------------------------- |
| **GitHub Copilot** (`copilot`, padrão) | não      | VS Code LM API    | `via: chat` usa o modelo do chat e explica no chat                           |
| **Anthropic** (`anthropic`)            | sim      | Messages (nativo) | `https://api.anthropic.com`                                                  |
| **OpenAI** (`openai`)                  | sim      | OpenAI-compatível | `https://api.openai.com/v1`                                                  |
| **Gemini API** (`gemini`)              | sim      | OpenAI-compatível | `https://generativelanguage.googleapis.com/v1beta/openai/`                   |
| **DeepSeek** (`deepseek`)              | sim      | OpenAI-compatível | `https://api.deepseek.com`                                                   |
| **Groq** (`groq`)                      | sim      | OpenAI-compatível | `https://api.groq.com/openai/v1` — camada gratuita rápida                    |
| **OpenRouter** (`openrouter`)          | sim      | OpenAI-compatível | `https://openrouter.ai/api/v1` — suporta modelos `:free`                     |
| **Cerebras** (`cerebras`)              | sim      | OpenAI-compatível | `https://api.cerebras.ai/v1` — inferência rápida com camada gratuita         |
| **Codestral** (`codestral`)            | sim      | OpenAI-compatível | `https://codestral.mistral.ai/v1` — API da Mistral focada em código          |
| **Mistral** (`mistral`)                | sim      | OpenAI-compatível | `https://api.mistral.ai/v1` — camada gratuita disponível                     |
| **Ollama** (`ollama`)                  | não      | OpenAI-compatível | `http://localhost:11434/v1` — local, o código não sai da máquina             |
| **Outro** (`custom`)                   | opcional | OpenAI-compatível | Configurado em `codelensAi.providers.custom` (LM Studio, Azure, vLLM…)       |

- **Chaves:** comando **Definir chave de API**. Ficam no cofre do VS Code, nunca no `settings.json`.
- **Modelos:** **Escolher modelo** lista os modelos do próprio provedor (nenhum nome fixo, porque mudam rápido) ou aceita digitação.
- **Sem chat, tudo é direto.** A mudança é aplicada no código e a explicação vai para o painel _Output › CodeLens IA · Explicações_
  (`codelensAi.explanationTarget`: `output` | `markdown` | `off`). A barra de status mostra o provedor ativo.
- **Explicar/Revisar** viram respostas no painel de explicações. **Testes** gera o arquivo de testes ao lado, sem ver o projeto
  nem rodar a suíte (use o Copilot em modo Agent para o fluxo completo).
- **Respostas cortadas** pelo limite de tokens não são aplicadas (`codelensAi.maxTokens`).
- **Fallback automático:** configure `codelensAi.fallbackProvider` e `codelensAi.fallbackModel` para alternar automaticamente caso o provedor principal falhe por cota (`429`/`402`), erro `5xx`, rede ou timeout.
- **Privacidade:** com provedor por API, o trecho de código vai para esse provedor. Só HTTPS (ou localhost).
  Endereço e modelo dos provedores só valem nas configurações de usuário, nunca vindos de um projeto.

## Exemplos de configuração (settings.json)

Os nomes de modelo mudam rápido, então os exemplos usam `NOME-DO-MODELO`. Para ver os nomes reais, rode
**CodeLens IA: Escolher modelo**: ele lista os modelos do provedor e grava a escolha por você.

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

- **Via chat** (padrão de Refatorar, Reforçar e Clean Code): o clique abre o chat do Copilot com `@codelens` já enviado.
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
- `codelensAi.modelId`: modelo das ações diretas (comando **CodeLens IA: Escolher modelo**). Vazio = último modelo usado no chat;
  sem histórico, a primeira ação direta pergunta qual usar e grava a escolha. Se o modelo estourar a cota do Copilot, o erro oferece
  trocar de modelo e repete a ação.
- `codelensAi.languages`, `symbolKinds`, `minLines`, `chatCommand`, `fallbackToChat` (padrão desligado: em caso de falha mostra o erro, com opções, e registra no painel Output › CodeLens IA).

Requer GitHub Copilot e uma extensão de linguagem que forneça _document symbols_ (ex.: C# Dev Kit para C#).
Configurações antigas `cleanLens.*` são migradas na primeira execução. Depois você pode apagá-las do `settings.json`.

<!-- ## 📦 Scripts do Projeto

- `npm install` — executa a instalação das dependências
- `npm run check` — executa formatador, linter e ordenação de imports nos arquivos
- `npm run format` — executa o formatador em um conjunto de arquivos
- `npm run lint` — executa verificações em um conjunto de arquivos
- `npm run test` — executa os testes unitários
- `npm run test:c` — executa os testes unitários com cobertura
- `npm run build` — compila a extensão (`src/` → `out/`)
- `npm run typecheck` — verifica os tipos TypeScript sem gerar arquivos
- `npm run package` — gera o vsix de instalação -->

## 📦 Dependências

✅ Zero dependências de runtime | Leve e segura  
🔄 Todas as devDependencies estão fixadas em versões exatas

## 📚 Documentação

- 🤝 **[Contribuindo](https://github.com/heliomarpm/codelens-ia/blob/main/docs/CONTRIBUTING.md)** — Conventional Commits e suíte de testes.
- 📜 **[Código de Conduta](https://github.com/heliomarpm/codelens-ia/blob/main/docs/CODE_OF_CONDUCT.md)** — Diretrizes da comunidade.

---

## 🤝 Contribuição e Suporte

Contribuições são bem-vindas, de diversas formas:

- ⭐ Dê uma estrela no repositório
- 🐞 Reporte bugs
- 💡 Sugira funcionalidades ou melhorias
- 🧾 Melhore a documentação
- 📢 Compartilhe o projeto

_Obrigado a todos que já contribuíram:_

[![Contributors](https://contrib.rocks/image?repo=heliomarpm/codelens-ia)](https://github.com/heliomarpm/codelens-ia/graphs/contributors)

## 💵 Apoie o Projeto

Se o `CodeLens IA` ajuda você, considere apoiar o seu desenvolvimento:

[![GitHub Sponsors][url-github-sponsors-badge]][url-github-sponsors]
[![PayPal][url-paypal-badge]][url-paypal]
[![Ko-fi][url-kofi-badge]][url-kofi]
[![Liberapay][url-liberapay-badge]][url-liberapay]

## 📝 Licença

Distribuído sob a licença [MIT License](https://github.com/heliomarpm/codelens-ia/blob/main/LICENSE) © [Heliomar P. Marques](https://github.com/heliomarpm). [🔝](#top)

Sinta-se à vontade para usar, personalizar e estender esses recursos em seus próprios ambientes de desenvolvimento.

---

<!-- Sponsor badges -->

<!-- GitHub Actions badges -->

<!-- other badges -->

[url-codefactor]: https://www.codefactor.io/repository/github/heliomarpm/codelens-ia
[url-codefactor-badge]: https://www.codefactor.io/repository/github/heliomarpm/codelens-ia/badge
[url-github-sponsors]: https://github.com/sponsors/heliomarpm
[url-github-sponsors-badge]: https://img.shields.io/badge/GitHub%20-Sponsor-1C1E26?style=for-the-badge&labelColor=1C1E26&color=db61a2
[url-kofi]: https://ko-fi.com/heliomarpm
[url-kofi-badge]: https://img.shields.io/badge/kofi-1C1E26?style=for-the-badge&labelColor=1C1E26&color=ff5f5f
[url-liberapay]: https://liberapay.com/heliomarpm
[url-liberapay-badge]: https://img.shields.io/badge/liberapay-1C1E26?style=for-the-badge&labelColor=1C1E26&color=f6c915
[url-license]: https://github.com/heliomarpm/codelens-ia/blob/main/LICENSE
[url-license-badge]: https://img.shields.io/badge/License-MIT-green.svg
[url-paypal]: https://bit.ly/paypal-sponsor-heliomarpm
[url-paypal-badge]: https://img.shields.io/badge/donate%20on-paypal-1C1E26?style=for-the-badge&labelColor=1C1E26&color=0475fe
[url-test]: https://github.com/heliomarpm/codelens-ia/actions/workflows/ci.yml
[url-test-badge]: https://github.com/heliomarpm/codelens-ia/actions/workflows/ci.yml/badge.svg
