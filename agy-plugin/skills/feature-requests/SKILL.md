---
name: feature-requests
description: Workflow and MCP tools for reading, implementing, and advancing Feature Requests via the standalone Feature Requests API.
---

# Feature Requests Workflow

Track and deliver user-filed improvement requests from the standalone **Feature Requests** service (`http://requests.localhost` / `http://127.0.0.1:8120/api/requests`).

## Mandatory First Action: Mark `IN_PROGRESS` Immediately

- **Step 1 (Fetch `next-batch`)**: Immediately call `requests_get(view="next-batch")` (pass `project` if working on a specific project, or configure `.feature-requests.json` in the repo root).
- **Step 2 (Exit Plan Mode at once if active)**: If the session is in Plan Mode, call `exit_plan_mode` **immediately** after reading `next-batch` — do **not** read codebase files or pre-investigate the full active queue in Plan Mode first.
- **Step 3 (Advance every `selected` item to `IN_PROGRESS` BEFORE reading code or spawning workers)**: Call `requests_advance(id=...)` for every item in `next-batch.selected` so its status is `IN_PROGRESS` in the database and UI **before** any file reading, code investigation, or subagent work begins.
- **Coordinator ownership of transitions**: When spawning parallel subagents for `selected` items, the coordinator advances all `selected` items to `IN_PROGRESS` before launching the subagents, and advances each item to `COMPLETED` (with `feedback`) as its subagent finishes, immediately re-querying `next-batch` to dispatch the next `selected` items.

## Status Flow & Rules

- **Linear flow**: `OPEN -> IN_PROGRESS -> COMPLETED -> HUMAN_VERIFIED` (one step per `requests_advance` call).
- **Rework branch**: `REOPENED -> IN_PROGRESS` (when the human reopens a `COMPLETED` or `HUMAN_VERIFIED` item with a comment).
- **Agent boundary**: Stop at `COMPLETED`. **Never** advance a `COMPLETED` request to `HUMAN_VERIFIED` unless the human explicitly confirms verification.
- **On-hold items**: Skip `onHold=true` requests (they return `409` on advance until unheld via `requests_hold`).
- **Task Identifier (UUID only)**: Always refer to feature requests by their `uuid` in `feedback`, commit messages, and user-facing summaries — **never** by the internal sequential DB `id`. Only pass numeric `id` internally to `requests_*` tools.
- **Completion report**: Always pass `feedback` (what changed, where, how to verify) when advancing from `IN_PROGRESS` to `COMPLETED`.

## MCP Tools

| Tool | Purpose |
| :--- | :--- |
| `requests_get` | Fetch one by `id`, or list `view` (`next-batch`, `active`, `staged`, `completed`, `all`, `statuses`, `projects`, `accuracy`, `guide`) with optional `project` & fuzzy filters. |
| `requests_create` | File a new request (`feature`, optional `description`, `project`, `parallelizable`). |
| `requests_update` | Edit `feature`, `description`, and/or `parallelizable` on an existing request. |
| `requests_settings` | Read or update `allowed_parallelization` (persisted in DB, default `1`). |
| `requests_advance` | Advance one step; include `feedback` when landing on `COMPLETED`. |
| `requests_reopen` | Move `COMPLETED`/`HUMAN_VERIFIED` back to `REOPENED` with optional `comment`. |
| `requests_hold` | Set or clear `on_hold` (`true`/`false`). |
| `requests_reorder` | Nudge one active row (`id` + `direction`: `up`/`down`/`top`/`bottom`) or set full order (`ids`). |
| `requests_delete` | Delete a request by `id`. |
