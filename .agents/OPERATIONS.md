# Operacoes, CI/CD e Infraestrutura

> Atualizado em: 2026-12-26

## Ambientes e Configuracao

Nao ha arquivo `.env.example` no repositorio. Configuracoes de pipeline (apenas nomes):

- Variaveis do repositorio GitHub:
  - `PUBLISH_MARKETPLACE`: quando `"true"`, habilita o job `publish-marketplace`.
  - `PUBLISH_OPENVSX`: quando `"true"`, habilita o job `publish-openvsx`.
- Variaveis do ambiente GitHub `marketplace` (OIDC Entra ID):
  - `AZURE_CLIENT_ID`: identificador do cliente para `azure/login@v3`.
  - `AZURE_TENANT_ID`: identificador do tenant para `azure/login@v3`.
- Segredos do repositorio GitHub:
  - `OVSX_PAT`: token para publicacao no Open VSX (`ovsx publish`).

## Pipelines de CI/CD

- `.github/workflows/ci.yml`:
  - Gatilho: `push` na branch `main` e `pull_request`.
  - Etapas (`ubuntu-latest`, Node.js `>=22`): `npm ci`, `npm test`, empacotamento com `npx --yes @vscode/vsce package --out codelens-ai.vsix` e upload do artefato `vsix`.
- `.github/workflows/release.yml`:
  - Gatilho: `push` de tags `v*`.
  - Job `package`: valida que a tag coincide com `version` em `package.json`, executa `npm ci`, `npm test`, empacota `codelens-ai.vsix`, faz upload do artefato e cria GitHub Release via `softprops/action-gh-release@v3`.
  - Job `publish-marketplace`: opcional (`PUBLISH_MARKETPLACE == 'true'`), autentica via OIDC (`azure/login@v3`) e publica com `vsce publish --azure-credential`.
  - Job `publish-openvsx`: opcional (`PUBLISH_OPENVSX == 'true'`), publica com `ovsx publish`.

## Processo de Deploy e Execucao

- Empacotamento local: `npm run package` (`vsce package`).
- Instalacao local: `code --install-extension codelens-ai-<versao>.vsix` (Origem: `README.md`).
- Nao ha Docker, Kubernetes ou IaC no repositorio.

## Observabilidade e Monitoramento

- Sem telemetria externa (`README.md`).
- Logs locais no painel `Output` do VS Code (`CodeLens AI` e `CodeLens AI · Explicacoes`).

## Notas da Equipe

_Espaço reservado para anotações manuais da equipe. A skill não altera esta seção._
