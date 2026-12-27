# Feature Requests MCP Server & Antigravity (`agy`) Plugin

Zero-dependency Python 3 **Model Context Protocol (MCP) server** (`stdio` JSON-RPC 2.0) and workflow skill for reading, prioritizing, implementing, and advancing Feature Requests from any repository.

Works out of the box with **Antigravity CLI (`agy`)**, **Claude Code**, **Cursor**, **Windsurf**, **Cline**, and any MCP-compatible coding agent.

## Installation

### Antigravity CLI (`agy`) — Global (all projects on your machine)
```bash
./install.sh
```
Symlinks the plugin (MCP server + `feature-requests` workflow skill) into `~/.gemini/config/plugins/feature-requests`.

### Antigravity CLI (`agy`) — Single repository
```bash
./install.sh /path/to/your-repo/.agents/plugins/feature-requests
```

### Claude Code / Cursor / Windsurf / Cline (Standard `stdio` MCP)
Point your MCP client at `server/mcp_server.py` (requires only Python 3.8+ standard library):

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

## Per-Project Configuration (Optional)

By default, the MCP server connects to `http://127.0.0.1:8120/api/requests` (or `FEATURE_REQUESTS_URL`).
To scope a repository to its own project tag, add `.feature-requests.json` in the repository root:

```json
{
  "project": "my-app",
  "apiUrl": "http://127.0.0.1:8120/api/requests"
}
```

Or configure via environment variables:
- `FEATURE_REQUESTS_URL` — API base URL (default: `http://127.0.0.1:8120/api/requests`)
- `FEATURE_REQUESTS_PROJECT` — optional default project filter/tag

## Provided MCP Tools
- `requests_get` (`next-batch`, `active`, `staged`, `completed`, `all`, `statuses`, `projects`, `accuracy`, `guide`, or single item by `id`)
- `requests_create`
- `requests_update`
- `requests_advance`
- `requests_reopen`
- `requests_hold`
- `requests_reorder`
- `requests_delete`
- `requests_settings`
