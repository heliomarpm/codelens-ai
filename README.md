<div id="top" align="center">
  <p>🇺🇸 English | 🇧🇷 <a href="README.pt-Br.md">Português</a></p>

  <img src="https://github.com/heliomarpm/codelens-ai/blob/main/assets/logo.png" alt="CodeLens AI" width="128" />
  <h1>
    CodeLens AI <a href="https://navto.me/heliomarpm" target="_blank"><img src="https://navto.me/assets/navigatetome-brand.png" width="32"/></a>
  </h1>

  [![CodeFactor][url-codefactor-badge]][url-codefactor]
  [![Test][url-test-badge]][url-test]
  [![License][url-license-badge]][url-license]

</div>

## 📚 About

**AI actions right where your code lives:** inline options above every function, method, and class to refactor, document, test, and review, plus **Conventional Commits messages** generated from your pending changes.

- **Inline buttons (CodeLens):** Refactor · Optimize · Clean Code · Document · Tests · More… (Explain, Review, Harden, Security, Type/Modernize, Split method, and Custom instruction). Results are applied directly to the file (`Ctrl+Z` undoes).
- **One-click commit message:** ✨ button in the Source Control message box, with optional emoji, breaking change detection, and per-project instructions.
- **The AI you already use:** GitHub Copilot, your own API key (Anthropic, OpenAI, Gemini, DeepSeek), or a local model (Ollama).

## Preview

| Inline CodeLens Actions | Conventional Commits in Source Control |
| :---: | :---: |
| ![CodeLens AI inline actions](./assets/screenshot-codelens.jpg) | ![CodeLens AI commit message](./assets/screenshot-commit.jpg) |

## Quick Start

1. **Install** the extension (from a `.vsix` package or Marketplace when available).
2. **Choose your AI provider** (optional if you already use GitHub Copilot): run **CodeLens AI: Select AI provider** from the Command Palette.
3. **Click any CodeLens** above a function/class — or click the **✨** button in Source Control to generate a Conventional Commit message.

## Requirements

- VS Code 1.95 or later (or a compatible fork). **GitHub Copilot is optional**: without it, use an API provider.
- A language extension that provides _document symbols_ (e.g., C# Dev Kit for C#, PHP IntelliSense/Intelephense for PHP).
- Default CodeLens languages: C#, TypeScript/JavaScript (and React), PHP, Python, Java, Go, Rust, Vue, Kotlin, Swift, Dart, C, and C++ (`codelensAi.languages`). Documentation (Document) recognizes `/** */`, `///`, and Python docstrings.

**TypeScript/JavaScript:** buttons also appear on object methods (`export const To = { method() {} }`), constant functions (`const f = () => {}`), and property functions (`foo: () => {}`). To display buttons on the object itself (like a class), add `"Object"` to `codelensAi.symbolKinds`.

## Privacy and Telemetry

- This extension **does not collect telemetry**.
- With the **Copilot** provider, snippets follow GitHub Copilot's policies. With an **API** provider, the selected snippet (and your prompt) is sent to that provider. **Ollama** keeps everything on your machine.
- API keys are stored in VS Code's secure vault (`SecretStorage`) and are only sent to the provider's own URL (HTTPS, or `localhost`). If you are working on company code, check your organization's policy before using external providers.

## Local Installation (.vsix)

Extensions › `⋯` menu › **Install from VSIX…**, or `code --install-extension codelens-ai-<version>.vsix`. Newer versions upgrade the existing installation.

## Actions

Inline: **Refactor · Optimize · Clean Code · Document · Tests · More…**
Under **More…**: Explain, Review, Harden, Security, Type/Modernize, Split method, and Custom instruction (opens an input box; the prompt uses the `{{input}}` variable). Any action with `"more": true` is placed in that menu.

**In test code** (files matching `codelensAi.testFilePatterns`, methods decorated with `[Fact]`, `#[Test]`, `@test`, or named like `testFoo`/`FooTest`), the **Tests** action is hidden. Use `"hideInTests": true` on any other action for the same behavior. The keyboard command (**Pick action for current symbol**) still lists all actions.

## Commit Messages

Where to find **CodeLens AI: Generate commit message** in Source Control:

- in the `...` (More Actions) menu of the **Changes** or **Staged Changes** group header (also on right-click);
- in the `...` (More Actions) menu of the Source Control title bar;
- in the ✨ button inside the message input box (only shown if not occupied by another extension such as Copilot);
- in the Command Palette.

It uses _staged_ files; if nothing is staged, it offers to use unstaged changes. Triggering it from the **Changes** group uses unstaged changes directly. The generated text is placed in the message input box for you to review before committing. Nothing is ever committed or pushed automatically.

```txt
feat(auth): ✨ add login with access token

fix(api)!: 💥 remove legacy "cpf" field from response

BREAKING CHANGE: field "cpf" was removed; use "documento".
```

- **Format:** `type(scope): subject`, with optional body and footer. Type and `BREAKING CHANGE:` remain in English; the rest follows `codelensAi.commit.language` (`pt-BR` by default, `en`, or `auto`, which matches the language of recent commits).
- **Breaking change:** detected by the model (removed/renamed public API, changed signature, removed config option, destructive migration). Adds `!` and the `BREAKING CHANGE:` footer.
- **Emoji:** `codelensAi.commit.emoji` (`auto` | `on` | `off`, default `auto`) enables emoji only if recent commits already use them, matching their position. Legacy `codelensAi.commit.useEmoji` is still respected if explicitly set. Both `on` and `off` **override instructions**. By default the emoji is placed after the colon (`feat: ✨ …`) to preserve compatibility with commitlint and semantic-release. `emojiPosition: "beforeType"` uses gitmoji style.
- **Split into atomic commits:** command **CodeLens AI: Split pending changes into commits (review and create)** (`codelensAi.commit.splitAll`) proposes multiple atomic commits in an editable Markdown plan. Review, reorder, edit messages, and click **Create commits** at the top of the file (secret files like `.env` and keys are never included automatically).
- **Pull Request description / Release Notes:** command **CodeLens AI: Generate Pull Request description / Release Notes** (`codelensAi.commit.prDescription`) compares a selected base branch/tag against `HEAD` (`git log --no-merges` + `git diff --stat`) and opens a ready-to-copy Markdown draft in a new tab (also available under the Source Control `...` menu).
- **Instructions:** `codelensAi.commit.instructions` (text) and `.codelens-ai/commit.md` in the repository (shared with the team; command **Create/open project commit instructions**). These are appended to the default rules.
- **Dedicated provider:** `codelensAi.commit.provider` and `commit.model` let you use a cheaper model specifically for commits.
- **What is sent to the model:** file summary and diff (size-limited; lockfiles, binaries, and generated files are excluded), branch name, and the last 10 commit subjects. With an API provider, this goes to the chosen provider.

## AI Providers

`codelensAi.provider` (command **CodeLens AI: Select AI provider**, global or per workspace):

| Provider                     | API Key  | Notes                                                               |
| ---------------------------- | -------- | ------------------------------------------------------------------- |
| **GitHub Copilot** (default) | no       | `via: chat` uses the chat model and explains in chat                |
| Anthropic                    | yes      | Native Messages API                                                 |
| OpenAI, Gemini API, DeepSeek | yes      | OpenAI-compatible protocol                                          |
| Ollama (local)               | no       | Code never leaves your machine; longer default timeout              |
| Custom                       | optional | OpenRouter, LM Studio, Azure… (`codelensAi.providers.custom`)       |

- **Keys:** command **Set API key**. Stored in VS Code `SecretStorage`, never in `settings.json`.
- **Models:** **Select model** lists available models from the provider (no hardcoded names) or accepts manual input.
- **Without chat, everything runs directly.** Changes are applied in code and explanations go to _Output › CodeLens AI · Explicações_ (`codelensAi.explanationTarget`: `output` | `markdown` | `off`). The status bar shows the active provider.
- **Explain/Review** write directly to the explanations output. **Tests** opens a new editor alongside with generated tests without scanning the whole project or running the test suite (use Copilot in Agent mode for the full workflow).
- **Truncated responses** hit by the token limit are never applied (`codelensAi.maxTokens`).
- **Automatic fallback:** set `codelensAi.fallbackProvider` and `codelensAi.fallbackModel` to automatically fall back when the primary provider hits quota limits (`429`/`402`), `5xx` errors, network failures, or timeouts.
- **Privacy:** with API providers, the code snippet is sent to that provider. HTTPS only (or `localhost`). Provider base URL and model are read from user settings only, never from a workspace.

## Configuration Examples (`settings.json`)

Model names change frequently, so these examples use `MODEL-NAME`. To see real model names, run **CodeLens AI: Select model**: it fetches the provider's model list and saves your selection.

**1. Switch everything to another provider** (e.g., DeepSeek). First run **Set API key**.

```json
"codelensAi.provider": "deepseek",
"codelensAi.providers": { "deepseek": { "model": "MODEL-NAME" } }
```

**2. Local model with Ollama** (no key; use the name shown by `ollama list`)

```json
"codelensAi.provider": "ollama",
"codelensAi.providers": { "ollama": { "model": "DOWNLOADED-MODEL-NAME" } }
```

**3. Other compatible service** (e.g., OpenRouter, LM Studio, Azure). Key is optional (**Set API key › Custom**).

```json
"codelensAi.provider": "custom",
"codelensAi.providers": {
  "custom": { "baseUrl": "https://openrouter.ai/api/v1", "protocol": "openai", "model": "MODEL-NAME" }
}
```

**4. Copilot as default, with a different model for specific actions** (`actionOverrides`, by action id)

```json
"codelensAi.provider": "copilot",
"codelensAi.actionOverrides": {
  "doc":      { "provider": "deepseek",  "model": "MODEL-NAME" },
  "refactor": { "provider": "anthropic", "model": "MODEL-NAME" }
}
```

Here Document and Refactor run directly via API (no chat); all other actions stay on Copilot.

**5. Override only the Copilot model for a direct action** (e.g., Document)

```json
"codelensAi.actionOverrides": { "doc": { "model": "COPILOT-MODEL-ID" } }
```

The ID is shown in **Select model** (with Copilot active). Chat-based actions always use the model selected in the chat panel.

**6. Per-project provider:** set `"codelensAi.provider"` in the workspace's `.vscode/settings.json` (or use **Select AI provider › Only in this workspace**). Provider base URL and model always stay in user settings.

Action IDs: `refactor`, `harden`, `clean`, `doc`, `test`, `explain`, `review`, `optimize`, `security`, `modernize`, `split`, `custom`.

## How It Works (Copilot Provider)

- **Via chat** (default for Refactor, Harden, and Clean Code): clicking opens Copilot chat with `@codelens` pre-filled. It uses the **model selected in chat**, applies the edit to the file, and explains what changed.
- **Direct** (default for Document): runs without opening chat. Replaces the existing docblock (or inserts one) above the signature; in Python it updates the body docstring.
- **Tests** (`type: "chat"`): sends the prompt to chat in its current mode. In **Agent** mode, Copilot searches for an existing test file, adds the new tests, and runs the suite. In Ask mode, it only generates the code.
- `Ctrl+Z` undoes. If the file changes during generation, nothing is applied.

## Configuration

- `codelensAi.applyMode`: `apply` (default) or `diff` (shows a diff and asks before applying).
- `codelensAi.actions`: add/edit actions. Variables: `{{code}}`, `{{language}}`, `{{file}}`, `{{name}}`.
  `type`: `replace` | `doc` | `newFile` | `chat`. `via`: `chat` | `direct`.
- `codelensAi.modelId`: model for direct actions (**CodeLens AI: Select model**). Empty = last model used in chat; with no history, the first direct action prompts once and saves your choice. If Copilot quota is exceeded, the error offers to pick another model and retry.
- `codelensAi.languages`, `symbolKinds`, `minLines`, `chatCommand`, `fallbackToChat` (off by default: on failure it shows an error with options and logs details to _Output › CodeLens AI_).

Requires GitHub Copilot (or an API provider) and a language extension providing _document symbols_ (e.g., C# Dev Kit for C#).
Legacy `cleanLens.*` settings are migrated on first run, after which you can safely remove them from `settings.json`.

<!-- ## 📦 Project Scripts

- `npm install` — install dependencies
- `npm run check` — run formatter, linter, and import sorting
- `npm run format` — format files with Biome
- `npm run lint` — run linter checks with Biome
- `npm run test` — run unit tests
- `npm run test:c` — run unit tests with coverage
- `npm run build` — compile the extension (`src/` → `out/`)
- `npm run typecheck` — run TypeScript type checking without emitting files
- `npm run package` — package the `.vsix` installer -->

## 📦 Dependencies

✅ Zero runtime dependencies | Lightweight and secure
🔄 All devDependencies are maintained cleanly in `package.json`

## 📚 Documentation

- 🤝 **[Contributing](https://github.com/heliomarpm/codelens-ai/blob/main/docs/CONTRIBUTING.md)** — Conventional Commits and test suite.
- 📜 **[Code of Conduct](https://github.com/heliomarpm/codelens-ai/blob/main/docs/CODE_OF_CONDUCT.md)** — Community guidelines.

---

## 🤝 Contributing and Support

Contributions are welcome in many forms:

- ⭐ Star the repository
- 🐞 Report bugs
- 💡 Suggest features or improvements
- 🧾 Improve documentation
- 📢 Share the project

_Thank you to everyone who has contributed:_

[![Contributors](https://contrib.rocks/image?repo=heliomarpm/codelens-ai)](https://github.com/heliomarpm/codelens-ai/graphs/contributors)

## 💵 Support the Project

If `CodeLens AI` helps you, consider supporting its development:

[![GitHub Sponsors][url-github-sponsors-badge]][url-github-sponsors]
[![PayPal][url-paypal-badge]][url-paypal]
[![Ko-fi][url-kofi-badge]][url-kofi]
[![Liberapay][url-liberapay-badge]][url-liberapay]

## 📝 License

Distributed under the [MIT License](https://github.com/heliomarpm/codelens-ai/blob/main/LICENSE) © [Heliomar P. Marques](https://github.com/heliomarpm). [🔝](#top)

Feel free to use, customize, and extend these features in your own development environments.

---

<!-- Sponsor badges -->
[url-github-sponsors]: https://github.com/sponsors/heliomarpm
[url-github-sponsors-badge]: https://img.shields.io/badge/GitHub%20-Sponsor-1C1E26?style=for-the-badge&labelColor=1C1E26&color=db61a2
[url-kofi]: https://ko-fi.com/heliomarpm
[url-kofi-badge]: https://img.shields.io/badge/kofi-1C1E26?style=for-the-badge&labelColor=1C1E26&color=ff5f5f
[url-liberapay]: https://liberapay.com/heliomarpm
[url-liberapay-badge]: https://img.shields.io/badge/liberapay-1C1E26?style=for-the-badge&labelColor=1C1E26&color=f6c915
[url-paypal]: https://bit.ly/paypal-sponsor-heliomarpm
[url-paypal-badge]: https://img.shields.io/badge/donate%20on-paypal-1C1E26?style=for-the-badge&labelColor=1C1E26&color=0475fe

<!-- GitHub Actions badges -->
[url-test]: https://github.com/heliomarpm/codelens-ai/actions/workflows/ci.yml
[url-test-badge]: https://github.com/heliomarpm/codelens-ai/actions/workflows/ci.yml/badge.svg
[url-coverage-badge]: https://img.shields.io/endpoint?url=https://heliomarpm.github.io/codelens-ai/coverage/coverage-badge.json
[url-coverage-report]: https://heliomarpm.github.io/codelens-ai/coverage
[url-codeql]: https://github.com/heliomarpm/codelens-ai/actions/workflows/codeql.yml/badge.svg

<!-- other badges -->
[url-codefactor]: https://www.codefactor.io/repository/github/heliomarpm/codelens-ai
[url-codefactor-badge]: https://www.codefactor.io/repository/github/heliomarpm/codelens-ai/badge
[url-deepscan]: https://deepscan.io/dashboard#view=project&tid=19612&pid=28935&bid=933374
[url-deepscan-badge]: https://deepscan.io/api/teams/19612/projects/28935/branches/933374/badge/grade.svg
[url-downloads]: http://badge.fury.io/js/@heliomarpm/codelens-ai.svg
[url-downloads-badge]: https://img.shields.io/npm/d18m/@heliomarpm/codelens-ai.svg
[url-npm]: https://www.npmjs.com/package/@heliomarpm/codelens-ai
[url-npm-badge]: https://img.shields.io/npm/v/@heliomarpm/codelens-ai.svg

[stack-badge]: https://img.shields.io/github/package-json/dependency-version/heliomarpm/codelens-ai/dev/@types/vscode
[url-license]: https://github.com/heliomarpm/codelens-ai/blob/main/LICENSE
[url-license-badge]: https://img.shields.io/badge/License-MIT-green.svg
