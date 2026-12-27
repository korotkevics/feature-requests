# Feature Requests AGY CLI Plugin

Standalone skill and MCP server for managing Feature Requests from any repository via Antigravity CLI (`agy`).

## Installation

### Global (all projects on this machine)
```bash
./install.sh
```
This symlinks the plugin into `~/.gemini/config/plugins/feature-requests`.

### Single repository
```bash
./install.sh /path/to/your-repo/.agents/plugins/feature-requests
```

## Per-Project Configuration (Optional)

By default, the MCP server talks to `http://127.0.0.1:8120/api/requests` (or `FEATURE_REQUESTS_URL`).
To scope a repository to its own project tag, create `.feature-requests.json` in the repository root:

```json
{
  "project": "my-app",
  "apiUrl": "http://127.0.0.1:8120/api/requests"
}
```

Or set environment variables:
- `FEATURE_REQUESTS_URL` (default: `http://127.0.0.1:8120/api/requests`)
- `FEATURE_REQUESTS_PROJECT` (optional default project filter/tag)

## Provided MCP Tools
- `requests_get` (`next-batch`, `active`, `staged`, `completed`, `all`, `statuses`, `projects`, `guide`, or by `id`)
- `requests_create`
- `requests_update`
- `requests_advance`
- `requests_reopen`
- `requests_hold`
- `requests_reorder`
- `requests_delete`
- `requests_settings`
