# GitHub AI Setup Guide

A Manifest V3 Chrome extension that analyzes GitHub repositories and generates a beginner-oriented `setup.sh` workflow, with optional LLM refinement and an Easy Mode UI for non-technical users.

> **Scope**
> This repository contains a browser extension codebase only. There is no build pipeline, package manager config, or backend service in this repo.

## Architecture Overview

The extension is organized into four runtime roles:

| Runtime | File | Responsibility |
|---|---|---|
| Content Script | [content.js](./content.js) | Detects `owner/repo` from GitHub URLs and notifies the service worker. |
| Service Worker | [background.js](./background.js) | Orchestrates repository analysis, prompt assembly, stack inference, and LLM calls. |
| Popup UI | [popup.html](./popup.html), [popup.js](./popup.js) | Renders Easy/Advanced modes, settings persistence, script preview/copy/download, and status output. |
| Shared Logic | [utils.js](./utils.js) | GitHub API clients, marker/entrypoint inference, prompt generation, and draft script generation. |

### Entry Points

- Extension manifest: [manifest.json](./manifest.json)
- Popup entry document: [popup.html](./popup.html)
- Service worker module: [background.js](./background.js)
- Content script injection target: `https://github.com/*`

## Technical Decisions and Patterns

- **Manifest V3 with service worker messaging**
  - Uses `chrome.runtime.onMessage` request/response flows for asynchronous orchestration.
  - Reference: [Chrome Extensions Architecture Overview](https://developer.chrome.com/docs/extensions/mv3/architecture-overview/)

- **Heuristic stack inference**
  - Marker-file detection from repository trees (`package.json`, `requirements.txt`, `pyproject.toml`, etc.).
  - Entry-point candidate matching and fallback regex for `main.*` patterns.

- **Provider-agnostic LLM integration**
  - Supports OpenAI-compatible chat endpoints, OpenAI Responses API shape, Anthropic Messages API, and Groq OpenAI-compatible API.
  - Extracts script blocks from markdown and degrades gracefully to raw model payload when parsing fails.

- **Progressive UX**
  - Easy Mode: OS-aware run commands, pre-check commands, troubleshooting hints, and `setup.sh` download.
  - Advanced Mode: provider selection, endpoint/model/api key settings, prompt visibility, raw model output.

- **Rate-limit awareness**
  - GitHub API error handling reads `x-ratelimit-remaining` and `x-ratelimit-reset` headers and returns actionable reset guidance.

## Interesting Implementation Details

- URL parsing for repository extraction uses the [URL API](https://developer.mozilla.org/docs/Web/API/URL).
- Network requests use [Fetch API](https://developer.mozilla.org/docs/Web/API/Fetch_API) with provider-specific headers/body formats.
- Script download uses [Blob](https://developer.mozilla.org/docs/Web/API/Blob) and [URL.createObjectURL](https://developer.mozilla.org/docs/Web/API/URL/createObjectURL_static).
- Popup settings persistence uses `chrome.storage.local`.
- OS detection uses `chrome.runtime.getPlatformInfo`.

## External Dependencies and Integrations

This repository does not include npm or pip dependencies. It relies on:

- [Chrome Extensions API](https://developer.chrome.com/docs/extensions/reference/)
- [GitHub REST API (Git Trees)](https://docs.github.com/en/rest/git/trees)
- [GitHub REST API (Repository Contents)](https://docs.github.com/en/rest/repos/contents)
- [OpenAI API](https://platform.openai.com/docs/api-reference)
- [Anthropic Messages API](https://docs.anthropic.com/en/api/messages)
- [Groq API (OpenAI-compatible)](https://console.groq.com/docs/openai)

## Environment and Secrets

No `.env` usage exists inside this extension codebase.

Secrets are entered in the popup and stored in extension local storage:

- `githubToken` (optional; raises GitHub API limits)
- `llmApiKey`
- `llmEndpoint`
- `llmModel`
- `llmProvider`

> **Security note**
> Values are stored via `chrome.storage.local`; treat machine/browser profile access as sensitive.

## Project Structure

```text
root/
├── background.js
├── content.js
├── manifest.json
├── popup.html
├── popup.js
└── utils.js
```

This is a flat repository layout. Runtime concerns are separated by file role (content script, service worker, popup UI, shared utility logic).

## Installation and Setup

### Prerequisites

- Chromium-based browser with Developer Mode support for unpacked extensions.
- Optional API credentials:
  - GitHub token for higher rate limits.
  - LLM API key for model-generated refinement.

### Local setup (no build step)

```bash
# clone repository
git clone <your-repo-url>
cd github-ai-setup-extension
```

Load the extension as unpacked from the repository root in your browser’s extensions page.

### Runtime permissions (from manifest)

- `activeTab`
- `scripting`
- `storage`
- host permissions:
  - `https://github.com/*`
  - `https://api.github.com/*`
  - `https://*/*`

## Feature Highlights

- GitHub repository detection from active URL.
- Recursive file-tree retrieval (`?recursive=1`) from GitHub Trees API.
- Marker-file and entrypoint inference for stack classification.
- Prompt assembly for setup-script generation.
- Draft `setup.sh` generation without LLM dependency.
- Optional LLM refinement with multi-provider support.
- Easy Mode:
  - OS-aware command hints
  - pre-check command generation
  - script download and copy
  - troubleshooting checklist
- Advanced Mode:
  - provider presets
  - endpoint-based provider auto-detection
  - raw model output visibility for debugging

<details>
  <summary><strong>LLM Compatibility Notes</strong></summary>

- OpenAI-compatible `chat/completions` shape is supported.
- OpenAI `responses` endpoint shape is supported.
- Anthropic `messages` API shape is supported.
- If markdown extraction fails, raw JSON is surfaced to aid parser updates.

</details>

<details>
  <summary><strong>Known Constraints</strong></summary>

- GitHub unauthenticated requests are rate-limited.
- Stack inference is heuristic and marker-file driven.
- The extension generates shell scripts but does not execute them.
- `https://*/*` host permission is broad and may need tightening for store publication.

</details>

## Contributing

Contributions are welcome.

1. Keep changes scoped and reviewable.
2. Preserve messaging contracts between popup/content/background.
3. Add/adjust inference rules in [utils.js](./utils.js) with deterministic behavior.
4. Validate fallback behavior for unknown stacks and provider response variants.
5. Test flows against both authenticated and unauthenticated GitHub API usage.

Use pull requests with clear rationale, screenshots for popup UX changes, and reproduction steps for bug fixes.

## License

No license file is currently present in this repository.

> Add a `LICENSE` file before first public release (for example MIT, Apache-2.0, or another project-appropriate license).
