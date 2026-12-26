# Clean Lens

CodeLens acima de funções, métodos e classes: **Refatorar · Robustecer · Clean Code · Documentar · Testes**.
O resultado é gerado e aplicado direto no código, sem passar pelo chat.

## Como funciona
- Clique na ação: o modelo (GitHub Copilot via API de modelos do VS Code) gera o resultado e a extensão aplica no arquivo. `Ctrl+Z` desfaz.
- **Documentar** substitui o docblock existente (ou cria um novo) acima da assinatura. Em Python, mexe na docstring dentro do corpo.
- **Testes** abre o código gerado em um novo editor ao lado.
- Na primeira vez o VS Code pede permissão para a extensão usar o modelo.

## Configuração principal
- `cleanLens.applyMode`: `apply` (padrão), `diff` (mostra o diff e pergunta) ou `chat` (só envia ao chat).
- `cleanLens.modelId`: modelo usado. Use o comando **Clean Lens: Escolher modelo de IA**.
- `cleanLens.actions`: adicione/edite ações. Variáveis: `{{code}}`, `{{language}}`, `{{file}}`, `{{name}}`.
  `type`: `replace` | `doc` | `newFile` | `chat`.
- `cleanLens.languages`, `cleanLens.symbolKinds`, `cleanLens.minLines`, `cleanLens.chatCommand`, `cleanLens.fallbackToChat`.

Requer uma extensão de linguagem que forneça *document symbols* (ex.: C# Dev Kit para C#).
Comando alternativo por teclado: **Clean Lens: Escolher ação para o símbolo atual**.

## Desenvolvimento
```
npm install
npm run compile
node out/text.test.js
npx @vscode/vsce package
```
