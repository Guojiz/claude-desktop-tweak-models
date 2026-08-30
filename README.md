# Claude Desktop Tweak Models

[中文说明](README.zh-CN.md) | English

<p align="center">
  <a href="https://guojiz.github.io/"><img alt="Website" src="https://img.shields.io/badge/website-guojiz.github.io-111111?style=flat-square"></a>
  <a href="https://github.com/Guojiz/Sponsors"><img alt="Sponsor" src="https://img.shields.io/badge/sponsor-support-111111?style=flat-square"></a>
</p>

<p align="center">
  <a href="https://guojiz.github.io/"><strong>Author website</strong></a>
  · <a href="https://x.com/guojizh">X</a>
  · <a href="https://space.bilibili.com/3493114115263006">Bilibili</a>
  · <a href="https://youtube.com/@guojizh">YouTube</a>
  · <a href="https://github.com/Guojiz/Sponsors">Sponsor</a>
</p>


A **Windows and macOS helper for Claude Desktop**. It relaxes Claude Desktop's local model ID validation for third-party Gateway / Mantle providers, so a provider can use its real model name, such as `glm-5.2`, instead of a route that must look like an Anthropic model.

This project targets **Claude Desktop on Windows and macOS**. It is not Claude Code and not Claude Web.

> **Choose by client:** this project is for **Claude Desktop**. [ClawGod](https://github.com/0Chencc/clawgod) targets **Claude Code**. They serve different products and are not direct replacements.

The patch is still the simplest path when Claude Desktop accepts real third-party model IDs. If a Claude Desktop update breaks the patch, use the optional Hanako-style local router and expose the real upstream model as a Claude-looking model ID. See [docs/hanako-style-router.zh-CN.md](docs/hanako-style-router.zh-CN.md).

Note: `router/` is currently an experimental universal-routing foundation. In this round it has only been checked locally for syntax, `/status`, and `/v1/models`; real Claude Desktop end-to-end traffic and real upstream provider calls have not been tested yet.

## Scope

- It only handles Claude Desktop's local model ID validation issue.
- It does not request, store, print, or upload API keys.
- It does not create a third-party model service for you.
- It does not enable Developer Mode for you.
- Third-party model endpoints, pricing, reliability, and terms are controlled by their providers.

## Project relationship notice

This project is not an official project of Anthropic, Claude, or any third-party model provider, and it is not part of the official Claude Desktop or Claude Code codebase. Names such as Claude, Anthropic, Gateway, Mantle, and Zhipu are used only to describe compatibility targets, configuration scenarios, and user interface labels. Users are responsible for checking that their own use complies with the terms of the software and model services they choose to use.

## Quick use

### macOS

Clone the repository, then run:

```bash
node macos/claude-tweak-models.mjs detect
node macos/claude-tweak-models.mjs install
node macos/claude-tweak-models.mjs verify
```

The macOS helper leaves `/Applications/Claude.app` untouched and creates an ad-hoc-signed managed copy at `~/Applications/Claude Tweak Models.app`. See [macos/README.md](macos/README.md).

### Windows

Open PowerShell and run the one-line launcher from this repository:

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -Command "iex (irm 'https://raw.githubusercontent.com/Guojiz/claude-desktop-tweak-models/main/Run-Latest.ps1')"
```

The helper opens a small Windows UI. Click **Detect**, then **Apply Patch**. Windows may ask for administrator permission.

After the platform helper finishes, reopen the patched Claude Desktop app and configure your provider in Claude Desktop's own third-party inference / models / providers page.

## Recommended order

1. Open Claude Desktop once.
2. Enable Developer Mode in Claude Desktop settings.
3. Open the third-party inference / models / providers page once.
4. Run the helper for your platform and apply/install the patch.
5. Reopen Claude Desktop, then add or save your provider.

If you already ran the helper first, that is also fine. Apply the change, reopen Claude Desktop, enable Developer Mode, then configure the provider.

## Optional local router

The optional router under `router/` follows openhanako's provider routing shape: provider catalog, provider registry, composite `{ provider, id }` model refs, and a runtime model projection. Claude sees a configurable model ID, while the router keeps the real upstream provider/model internally.

Use it when you want multiple providers, or when a Claude Desktop update makes real third-party model IDs fail again. The status page tells you exactly which Model ID to paste into Claude Desktop.

## What it does

- Detects the installed Claude Desktop build and known validation patterns.
- Adjusts the Gateway / Mantle model ID validation logic.
- On Windows, backs up changed package files and provides Detect, Apply Patch, and Restore actions.
- On macOS, creates a separate managed app copy, updates ASAR file/block integrity and the plist header hash, then ad-hoc signs and verifies all nested code.
- Does not store, print, or request any API key.

## What it does not do

- The patch tool itself does not create or run a local gateway. The optional router under `router/` is separate.
- It does not configure Zhipu, OpenAI-compatible, or Anthropic-compatible endpoints for you.
- It does not enable Developer Mode for you.
- It does not edit `hosts`.
- It does not disable Claude Desktop, Microsoft Store, or system updates.

## Configure your provider

After applying the change, open Claude Desktop:

1. Open Settings.
2. Enable Developer Mode if needed.
3. Open the third-party inference / models / providers section.
4. Add your provider using Claude Desktop's own UI.
5. Enter the provider's base URL, auth scheme, API key, and real model ID.

Example for a Claude-compatible Zhipu endpoint:

```text
Provider: Gateway
Gateway base URL: https://open.bigmodel.cn/api/anthropic
Gateway auth scheme: bearer
Model ID: glm-5.2
Display name: GLM-5.2
Model discovery: off
```

Zhipu's Claude-compatible gateway documentation:

https://docs.bigmodel.cn/cn/guide/develop/claude/introduction

## Console use

macOS:

```bash
node macos/claude-tweak-models.mjs detect
node macos/claude-tweak-models.mjs install
node macos/claude-tweak-models.mjs verify
```

Windows:

```powershell
.\Patch-Claude-ThirdParty-Models.ps1
```

Common parameters:

```powershell
.\Patch-Claude-ThirdParty-Models.ps1 -NoGui -DryRun
.\Patch-Claude-ThirdParty-Models.ps1 -NoGui -Revert
```

`Protect-Claude-Zhipu-GLM52.ps1` is kept only as a legacy compatibility filename from the original GLM-5.2 test case.

## Troubleshooting

- If Detect says Claude Desktop was not found, install Claude Desktop, open it once, then rerun the helper.
- On Windows, approve the administrator request if Apply Patch needs it.
- On macOS, the installer refuses to overwrite an existing managed copy; keep or move that copy before rebuilding after an update.
- If Claude updates later, rerun the helper because the changed files may be replaced.
- If the script says no known validation snippet was found, Claude Desktop changed its bundled structure and this matching rule needs an update.

## Contributing

Issues, pull requests, and compatibility notes are welcome, especially for:

- Claude Desktop packaging changes;
- other Anthropic-compatible model provider examples;
- macOS and Windows version differences;
- clearer screenshots or troubleshooting notes;
- detection, restore, and documentation improvements.

## Website and other links

No separate product site is required for this repository. The public face of the work is the author website, this GitHub repo, and the projects below.

| | |
| --- | --- |
| **Author website** | https://guojiz.github.io/ |
| **X** | https://x.com/guojizh |
| **Bilibili** | https://space.bilibili.com/3493114115263006 |
| **YouTube** | https://youtube.com/@guojizh |
| **Sponsor** | https://github.com/Guojiz/Sponsors |

### Other open-source projects

- [GitLearnOS](https://guojiz.github.io/gitlearnos/) — learner-owned Git memory
- [Word Snap](https://guojiz.github.io/word-snap/) — bilingual vocabulary matching
- [AI Subtitle Extractor](https://github.com/Guojiz/ai-subtitle-extractor)
- [Design Master](https://github.com/Guojiz/design-master)
- [AI Video Studio](https://github.com/Guojiz/comfyui-minimax-h3-studio)
- [llm-provider-compat](https://github.com/Guojiz/llm-provider-compat)
- [Claude Desktop Tweak Models](https://github.com/Guojiz/claude-desktop-tweak-models)
- All projects: [github.com/Guojiz](https://github.com/Guojiz)

## License

MIT License. See [LICENSE](LICENSE).