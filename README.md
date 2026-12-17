# Feature Requests

[![Listed on mcpservers.org](https://mcpservers.org/badge.svg)](https://mcpservers.org/servers/korotkevics/feature-requests)

Standalone backlog & long-press suggestion service for multiple local/internal apps.

## Run

```bash
git clone <repo-url> feature-requests
cd feature-requests
docker compose up -d
```

- **UI:** `http://127.0.0.1:3050` (or `http://requests.localhost` if behind Caddy)
- **API:** `http://127.0.0.1:8120/api/requests`
- **Postgres:** `127.0.0.1:5490` (`feature_requests` / `feature_requests`)

## How It Works

- **Long-press & dialog:** Holding still for `600ms` anywhere in an integrated app summons a floating 💡 button near the pointer (ignoring clicks, drags, and inputs). Clicking it opens a modal prefilled with the element's breadcrumb path (`App / Page / Section`), a Markdown description editor, and parallelization options.
- **Tabs & workflow:** The dashboard groups work into **Active** (priority-ordered `OPEN` / `REOPENED` / `IN_PROGRESS` / `TIMED_OUT` items with drag-and-drop ordering and on-hold toggles), **Staged** (`COMPLETED` items with agent feedback ready to verify or reopen with a comment), and **Completed** (`HUMAN_VERIFIED` archive with accuracy metrics). All updates sync live over WebSockets.

#### Long-press capture to Active queue (Demo)
![Feature Requests Demo](./docs/screenshots/demo.gif)

#### Staged & Completed rollback to Active (`REOPENED`)
![Staged and Completed Rollback Demo](./docs/screenshots/rollback-demo.gif)

#### Active Backlog Dashboard
![Feature Requests Dashboard](./docs/screenshots/dashboard.png)

#### Long-Press Feature Request Dialog
![Long-Press Feature Request Dialog](./docs/screenshots/long-press-dialog.png)

#### Reopened Request Conversation History
![Reopened Request Conversation History](./docs/screenshots/reopen-history-dialog.png)

## Onboard a Project

#### Long-press capture across Calculator, Notes, and Todo sample apps
![Long-press capture across Calculator, Notes, and Todo apps](./docs/screenshots/samples.gif)

### 1. Add the long-press widget (600ms hold anywhere on page)

Plain HTML / any framework:
```html
<script src="http://requests.localhost/widget.js"></script>
<feature-requests-capture project="my-app" api-url="http://requests.localhost/api/requests"></feature-requests-capture>
```

React (`@korotkevics/feature-requests-ui`):
```tsx
import { SuggestionCapture } from '@korotkevics/feature-requests-ui';

<SuggestionCapture project="my-app" apiBaseUrl="http://requests.localhost/api/requests" />
```

### 2. Optional: label page sections for breadcrumbs

The widget walks up from the pressed element to build `"App / Page / Section"`:
- `data-app="App Name"` on the page root
- `data-feature="Section"` on panels/widgets
- `data-no-suggest` to ignore an element

Headings (`h1`–`h6`), `.card-header`, `.modal-title`, and active tabs are picked up automatically.

### 3. AGY CLI plugin (optional)

```bash
./agy-plugin/install.sh
```

Add `.feature-requests.json` to your project's root to scope agent commands to that project:
```json
{
  "project": "my-app",
  "apiUrl": "http://127.0.0.1:8120/api/requests"
}
```

## Contributing & License

Built for day-to-day usability (vibe-coded to solve a real agentic workflow rather than over-engineered)—judge it by how it feels to use. Issues, PRs, and generic improvements are very welcome.

Licensed under the [MIT License](./LICENSE).
