# Feature Requests — In-App Feedback Widget & MCP Server for AI Coding Agents

[![CI](https://github.com/korotkevics/feature-requests/actions/workflows/ci.yml/badge.svg)](https://github.com/korotkevics/feature-requests/actions/workflows/ci.yml)
[![Latest Release](https://img.shields.io/github/v/release/korotkevics/feature-requests?label=release)](https://github.com/korotkevics/feature-requests/releases)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](./LICENSE)
[![Listed on mcpservers.org](https://mcpservers.org/badge.svg)](https://mcpservers.org/servers/korotkevics/feature-requests)
[![Live Demo](https://img.shields.io/badge/demo-try%20600ms%20long--press-ffc107?logoColor=212529)](https://korotkevics.github.io/feature-requests/)

Self-hosted visual feedback capture widget, real-time priority backlog, and **Model Context Protocol (MCP) server** for AI coding agents (**Antigravity (`agy`)**, **Claude Code**, **Cursor**, **Windsurf**, **Cline**, and any `stdio` MCP client).

Hold still for **`600ms`** anywhere in your web app to summon a floating 💡 capture button, prefilled with the clicked DOM element's breadcrumb (`App / Page / Section`). Queue prioritized feature requests or UI bug reports across multiple local or internal apps, and let your coding agents pull parallel batches, ship fixes, post completion reports, and track human-verified accuracy.

👉 **[Try the interactive 600ms long-press widget in your browser (no install)](https://korotkevics.github.io/feature-requests/)**

---

## Why Use Feature Requests?

- **Point-and-hold DOM context capture:** Stop typing out *"the button in the second card of the settings tab"*. A `600ms` hold extracts `"App / Page / Section"` automatically without hijacking normal clicks, drags, text selection, or form inputs.
- **Built for agentic & vibe-coding loops:** Agents claim batches via `requests_get(view="next-batch")`, mark items `IN_PROGRESS` live over WebSockets, and stop at `COMPLETED` with a Markdown completion report so a human always verifies (`HUMAN_VERIFIED`) or reopens (`REOPENED`) with review comments.
- **Works across any stack & framework:** Drop a single Shadow DOM Web Component (`<feature-requests-capture>`) into plain HTML, Vue, Svelte, Angular, or server-rendered pages—or import `<SuggestionCapture />` in React.
- **Zero-dependency MCP server, 100% self-hosted:** Runs locally via Docker Compose + Python 3 standard library (`stdio` JSON-RPC 2.0). No cloud SaaS accounts, external telemetry, or API keys.

---

## Quick Start

```bash
git clone https://github.com/korotkevics/feature-requests.git
cd feature-requests
docker compose up -d
```

- **Backlog Dashboard UI:** `http://127.0.0.1:3050` (or `http://requests.localhost` behind Caddy/reverse proxy)
- **REST & WebSocket API:** `http://127.0.0.1:8120/api/requests`
- **PostgreSQL:** `127.0.0.1:5490` (`feature_requests` / `feature_requests`)

---

## How It Works

- **600ms long-press & dialog:** Holding still for `600ms` anywhere in an integrated app summons a floating 💡 button near the cursor. Clicking it opens an isolated Shadow DOM modal prefilled with the element's breadcrumb path (`App / Page / Section`), a Markdown description editor, and parallelization controls.
- **3-stage human-in-the-loop dashboard:**
  - **Active:** Priority-ordered `OPEN`, `REOPENED`, `IN_PROGRESS`, and `TIMED_OUT` items with drag-and-drop ordering and on-hold toggles.
  - **Staged:** `COMPLETED` items with the AI agent's completion feedback, ready for you to verify or reopen with follow-up comments.
  - **Completed:** `HUMAN_VERIFIED` archive with first-pass agent accuracy metrics and daily throughput charts.

#### Long-press capture to Active queue (Demo)
![Feature Requests 600ms long-press capture demo](./docs/screenshots/demo.gif)

#### Staged & Completed rollback to Active (`REOPENED`)
![Staged and Completed Rollback Demo](./docs/screenshots/rollback-demo.gif)

#### Active Backlog Dashboard
![Feature Requests Backlog Dashboard](./docs/screenshots/dashboard.png)

#### Long-Press Feature Request Dialog
![Long-Press Feature Request Dialog](./docs/screenshots/long-press-dialog.png)

#### Reopened Request Conversation History
![Reopened Request Conversation History](./docs/screenshots/reopen-history-dialog.png)

---

## Connect Your AI Coding Agent (MCP Server)

The bundled MCP server ([`agy-plugin/server/mcp_server.py`](./agy-plugin/server/mcp_server.py)) uses only the **Python 3 standard library** over `stdio`.

### Option A: Antigravity CLI (`agy`) Plugin (MCP Server + Workflow Skill)

```bash
./agy-plugin/install.sh
```

Installs both the `feature-requests` MCP server and the autonomous batch-delivery skill globally into `~/.gemini/config/plugins/feature-requests` (or pass a target repo path for single-repo setup).

### Option B: Claude Code, Cursor, Windsurf, Cline & Any MCP Client

Add `mcp_server.py` to your client's `mcpServers` config (e.g. `.mcp.json`, `~/.claude.json`, `.cursor/mcp.json`, or `claude_desktop_config.json`):

```json
{
  "mcpServers": {
    "feature-requests": {
      "command": "python3",
      "args": ["/absolute/path/to/feature-requests/agy-plugin/server/mcp_server.py"],
      "env": {
        "FEATURE_REQUESTS_URL": "http://127.0.0.1:8120/api/requests"
      }
    }
  }
}
```

Or with Claude Code CLI:

```bash
claude mcp add feature-requests -- python3 /absolute/path/to/feature-requests/agy-plugin/server/mcp_server.py
```

### Per-Repository Project Scoping

Drop `.feature-requests.json` into any repository root so agent tool calls automatically scope to that app's backlog:

```json
{
  "project": "my-app",
  "apiUrl": "http://127.0.0.1:8120/api/requests"
}
```

### MCP Tools Reference

| Tool | Description |
| :--- | :--- |
| `requests_get` | Fetch a request by `id`, or query `view` (`next-batch`, `active`, `staged`, `completed`, `all`, `statuses`, `projects`, `accuracy`, `guide`) with project & fuzzy filters. |
| `requests_create` | File a new feature request (`feature`, optional `description`, `project`, `parallelizable`). |
| `requests_update` | Edit `feature`, `description`, or `parallelizable` on an existing item. |
| `requests_advance` | Advance status one step (`OPEN`/`REOPENED` → `IN_PROGRESS` → `COMPLETED` → `HUMAN_VERIFIED`) with completion `feedback`. |
| `requests_reopen` | Move a `COMPLETED` or `HUMAN_VERIFIED` item back to `REOPENED` with review `comment`. |
| `requests_hold` | Pause or resume an item (`on_hold: true | false`) so agents skip it. |
| `requests_reorder` | Reorder the active queue (`ids` list, or single `id` + `up` / `down` / `top` / `bottom`). |
| `requests_delete` | Permanently delete a request by `id`. |
| `requests_settings` | Read or update `allowed_parallelization` (how many requests agents can execute concurrently). |

---

## Embed the Widget in Any Web App

#### Long-press capture across Calculator, Notes, and Todo sample apps
![Long-press capture across Calculator, Notes, and Todo apps](./docs/screenshots/samples.gif)

### 1. Add the 600ms long-press widget

**Plain HTML / Vue / Svelte / Angular / SSR (Web Component with Shadow DOM isolation):**

```html
<script src="http://127.0.0.1:3050/widget.js"></script>
<feature-requests-capture
  project="my-app"
  api-url="http://127.0.0.1:8120/api/requests">
</feature-requests-capture>
```

*(Standalone `widget.iife.js` and `.tgz` npm tarballs are also attached to every [GitHub Release](https://github.com/korotkevics/feature-requests/releases).)*

**React (`@korotkevics/feature-requests-ui`):**

```tsx
import { SuggestionCapture } from '@korotkevics/feature-requests-ui';

<SuggestionCapture
  project="my-app"
  apiBaseUrl="http://127.0.0.1:8120/api/requests"
/>
```

### 2. Optional: enrich DOM breadcrumbs

The widget walks up from the pressed element to build `"App / Page / Section"` automatically from headings (`h1`–`h6`), active nav/tabs, `.card-header`, and `.modal-title`. You can fine-tune paths with HTML attributes:

- `data-app="App Name"` on the app shell or page root
- `data-feature="Section Name"` on cards, panels, or widgets
- `data-no-suggest` on elements that should ignore long-presses

---

## Architecture & Stack

- **Widget & Shared UI (`packages/ui`):** TypeScript, React 18, React-Bootstrap, IIFE Web Component with Shadow DOM style isolation.
- **Dashboard (`frontend`):** Vite + React 18 SPA served via Nginx (also hosts `/widget.js`) with live STOMP WebSocket updates.
- **Backend (`backend`):** Spring Boot 3.4 (Java 21), Spring Data JPA, WebSockets, Flyway migrations, PostgreSQL.
- **MCP Server & Skill (`agy-plugin`):** Zero-dependency Python 3 `stdio` MCP server + Antigravity workflow plugin.

## Contributing & License

Built for day-to-day usability in real multi-app agentic coding workflows. Issues, PRs, and improvements are welcome!

Licensed under the [MIT License](./LICENSE).
