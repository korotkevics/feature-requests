#!/usr/bin/env python3
"""Standalone Feature Requests MCP Server (stdio JSON-RPC 2.0)."""

import json
import os
import sys
import urllib.error
import urllib.parse
import urllib.request


def _load_config():
    cfg_path = os.path.join(os.getcwd(), ".feature-requests.json")
    file_cfg = {}
    if os.path.exists(cfg_path):
        try:
            with open(cfg_path, "r", encoding="utf-8") as f:
                file_cfg = json.load(f) or {}
        except Exception as e:
            # stdout is the JSON-RPC channel, so warn on stderr
            print(f"feature-requests: ignoring invalid {cfg_path}: {e}", file=sys.stderr)
            file_cfg = {}
    api_url = (
        os.environ.get("FEATURE_REQUESTS_URL")
        or file_cfg.get("apiUrl")
        or "http://127.0.0.1:8120/api/requests"
    ).rstrip("/")
    default_project = os.environ.get("FEATURE_REQUESTS_PROJECT") or file_cfg.get("project")
    return api_url, default_project


API_BASE, DEFAULT_PROJECT = _load_config()


def _requests_http_request(endpoint: str = "", method: str = "GET", payload: dict = None, params: dict = None):
    path = f"/{endpoint.lstrip('/')}" if endpoint else ""
    query = urllib.parse.urlencode({k: v for k, v in (params or {}).items() if v is not None})
    url = f"{API_BASE}{path}?{query}" if query else f"{API_BASE}{path}"
    data = json.dumps(payload).encode("utf-8") if payload is not None else None
    headers = {"Content-Type": "application/json"} if payload is not None else {}
    req = urllib.request.Request(url, data=data, headers=headers, method=method)
    try:
        with urllib.request.urlopen(req, timeout=30) as resp:
            raw = resp.read().decode("utf-8")
            return json.loads(raw) if raw.strip() else None
    except urllib.error.HTTPError as e:
        body = e.read().decode("utf-8", errors="replace")
        raise RuntimeError(f"HTTP {e.code} {e.reason}: {body}")


def _call_requests(fn):
    try:
        res = fn()
        return json.dumps(res, indent=2) if res is not None else "OK (no content)"
    except Exception as e:
        return f"Error: {e}"


def _resolve_project(arguments):
    p = arguments.get("project")
    if p is not None and str(p).strip():
        return str(p).strip()
    return DEFAULT_PROJECT


def tool_requests_get(arguments):
    req_id = arguments.get("id")
    if req_id is not None:
        return _call_requests(lambda: _requests_http_request(str(req_id)))
    project = _resolve_project(arguments)
    view = arguments.get("view", "active")
    if view == "all":
        return _call_requests(lambda: _requests_http_request(params={"project": project}))
    if view in ("statuses", "projects", "guide"):
        return _call_requests(lambda: _requests_http_request(view))
    if view in ("next-batch", "accuracy"):
        return _call_requests(lambda: _requests_http_request(view, params={"project": project}))
    if view not in ("active", "staged", "completed"):
        return f"Error: unknown view '{view}'. Expected active, staged, completed, all, statuses, projects, guide, accuracy, or next-batch."
    params = {
        "page": arguments.get("page", 0),
        "size": arguments.get("size", 20),
        "feature": arguments.get("feature"),
        "description": arguments.get("description"),
        "status": arguments.get("status"),
        "project": project,
    }
    if view in ("staged", "completed"):
        params["feedback"] = arguments.get("feedback")
    return _call_requests(lambda: _requests_http_request(view, params=params))


def tool_requests_create(arguments):
    feature = (arguments.get("feature") or "").strip()
    if not feature:
        return "Error: 'feature' is required."
    payload = {"feature": feature}
    project = _resolve_project(arguments)
    if project:
        payload["project"] = project
    if "description" in arguments:
        payload["description"] = arguments.get("description")
    if "parallelizable" in arguments and arguments.get("parallelizable") is not None:
        payload["parallelizable"] = bool(arguments.get("parallelizable"))
    return _call_requests(lambda: _requests_http_request(method="POST", payload=payload))


def tool_requests_update(arguments):
    req_id = arguments.get("id")
    if req_id is None:
        return "Error: 'id' is required."
    payload = {}
    for key in ("feature", "description"):
        if arguments.get(key) is not None:
            payload[key] = arguments[key]
    if arguments.get("parallelizable") is not None:
        payload["parallelizable"] = bool(arguments["parallelizable"])
    if not payload:
        return "Error: provide 'feature', 'description', and/or 'parallelizable' to update."
    return _call_requests(lambda: _requests_http_request(str(req_id), method="PATCH", payload=payload))


def tool_requests_advance(arguments):
    req_id = arguments.get("id")
    if req_id is None:
        return "Error: 'id' is required."
    payload = {k: arguments[k] for k in ("feedback", "verify") if arguments.get(k)} or None
    return _call_requests(lambda: _requests_http_request(f"{req_id}/advance", method="POST", payload=payload))


def tool_requests_reopen(arguments):
    req_id = arguments.get("id")
    if req_id is None:
        return "Error: 'id' is required."
    payload = {"comment": arguments["comment"]} if arguments.get("comment") else None
    return _call_requests(lambda: _requests_http_request(f"{req_id}/reopen", method="POST", payload=payload))


def tool_requests_hold(arguments):
    req_id = arguments.get("id")
    if req_id is None or "on_hold" not in arguments:
        return "Error: 'id' and 'on_hold' are required."
    return _call_requests(lambda: _requests_http_request(f"{req_id}/hold", method="POST", payload={"onHold": bool(arguments["on_hold"])}))


def tool_requests_reorder(arguments):
    ids = arguments.get("ids")
    if ids is not None:
        return _call_requests(lambda: _requests_http_request("order", method="POST", payload={"ids": ids}))
    req_id = arguments.get("id")
    direction = arguments.get("direction")
    if req_id is not None and direction:
        return _call_requests(lambda: _requests_http_request(f"{req_id}/move", method="POST", payload={"direction": direction}))
    return "Error: provide either 'ids' (full active order) or both 'id' and 'direction' (up/down/top/bottom)."


def tool_requests_delete(arguments):
    req_id = arguments.get("id")
    if req_id is None:
        return "Error: 'id' is required."
    return _call_requests(lambda: _requests_http_request(str(req_id), method="DELETE"))


def tool_requests_settings(arguments):
    allowed = arguments.get("allowed_parallelization")
    if allowed is not None:
        return _call_requests(lambda: _requests_http_request("settings", method="PUT", payload={"allowedParallelization": int(allowed)}))
    return _call_requests(lambda: _requests_http_request("settings"))


TOOLS = [
    {
        "name": "requests_get",
        "description": "Fetch Feature Requests: a single request by id, or a view ('next-batch', 'active', 'staged', 'completed', 'all', 'statuses', 'projects', 'accuracy', 'guide') with optional project & fuzzy filters. CRITICAL: Every item returned in `next-batch.selected` MUST be advanced to `IN_PROGRESS` via `requests_advance` immediately BEFORE any code investigation or subagent execution starts.",
        "inputSchema": {
            "type": "object",
            "properties": {
                "id": {"type": "integer"},
                "view": {"type": "string", "enum": ["next-batch", "active", "staged", "completed", "all", "statuses", "projects", "accuracy", "guide"], "default": "active"},
                "project": {"type": "string", "description": "Optional project tag filter (defaults to .feature-requests.json project if configured)."},
                "page": {"type": "integer", "default": 0},
                "size": {"type": "integer", "default": 20},
                "feature": {"type": "string"},
                "description": {"type": "string"},
                "feedback": {"type": "string"},
                "status": {"type": "string"}
            }
        }
    },
    {
        "name": "requests_create",
        "description": "Create a new Feature Request.",
        "inputSchema": {
            "type": "object",
            "properties": {
                "feature": {"type": "string"},
                "description": {"type": "string"},
                "project": {"type": "string"},
                "parallelizable": {"type": "boolean"}
            },
            "required": ["feature"]
        }
    },
    {
        "name": "requests_update",
        "description": "Update feature, description, and/or parallelizable on an existing Feature Request.",
        "inputSchema": {
            "type": "object",
            "properties": {
                "id": {"type": "integer"},
                "feature": {"type": "string"},
                "description": {"type": "string"},
                "parallelizable": {"type": "boolean"}
            },
            "required": ["id"]
        }
    },
    {
        "name": "requests_advance",
        "description": "Advance a Feature Request one step: OPEN/REOPENED -> IN_PROGRESS -> COMPLETED -> HUMAN_VERIFIED. Never advance past COMPLETED without explicit human confirmation.",
        "inputSchema": {
            "type": "object",
            "properties": {
                "id": {"type": "integer"},
                "feedback": {"type": "string"},
                "verify": {"type": "boolean", "description": "Set true only after explicit human confirmation, to advance COMPLETED -> HUMAN_VERIFIED."}
            },
            "required": ["id"]
        }
    },
    {
        "name": "requests_reopen",
        "description": "Reopen a COMPLETED or HUMAN_VERIFIED Feature Request back to REOPENED with an optional comment.",
        "inputSchema": {
            "type": "object",
            "properties": {
                "id": {"type": "integer"},
                "comment": {"type": "string"}
            },
            "required": ["id"]
        }
    },
    {
        "name": "requests_hold",
        "description": "Set or clear on_hold on a Feature Request.",
        "inputSchema": {
            "type": "object",
            "properties": {
                "id": {"type": "integer"},
                "on_hold": {"type": "boolean"}
            },
            "required": ["id", "on_hold"]
        }
    },
    {
        "name": "requests_reorder",
        "description": "Reorder active Feature Requests (pass ids array, or id + direction).",
        "inputSchema": {
            "type": "object",
            "properties": {
                "ids": {"type": "array", "items": {"type": "integer"}},
                "id": {"type": "integer"},
                "direction": {"type": "string", "enum": ["up", "down", "top", "bottom"]}
            }
        }
    },
    {
        "name": "requests_delete",
        "description": "Delete a Feature Request by id.",
        "inputSchema": {
            "type": "object",
            "properties": {"id": {"type": "integer"}},
            "required": ["id"]
        }
    },
    {
        "name": "requests_settings",
        "description": "Read or update allowed_parallelization setting.",
        "inputSchema": {
            "type": "object",
            "properties": {"allowed_parallelization": {"type": "integer"}}
        }
    }
]

DISPATCH = {
    "requests_get": tool_requests_get,
    "requests_create": tool_requests_create,
    "requests_update": tool_requests_update,
    "requests_advance": tool_requests_advance,
    "requests_reopen": tool_requests_reopen,
    "requests_hold": tool_requests_hold,
    "requests_reorder": tool_requests_reorder,
    "requests_delete": tool_requests_delete,
    "requests_settings": tool_requests_settings,
}


def main():
    for line in sys.stdin:
        line = line.strip()
        if not line:
            continue
        try:
            req = json.loads(line)
        except Exception:
            resp = {"jsonrpc": "2.0", "id": None, "error": {"code": -32700, "message": "Parse error"}}
            sys.stdout.write(json.dumps(resp) + "\n")
            sys.stdout.flush()
            continue
        req_id = req.get("id")
        method = req.get("method")
        if method == "initialize":
            resp = {
                "jsonrpc": "2.0",
                "id": req_id,
                "result": {
                    "protocolVersion": "2024-11-05",
                    "capabilities": {"tools": {}},
                    "serverInfo": {"name": "feature-requests", "version": "1.0.0"},
                },
            }
        elif method == "notifications/initialized":
            continue
        elif method == "tools/list":
            resp = {"jsonrpc": "2.0", "id": req_id, "result": {"tools": TOOLS}}
        elif method == "tools/call":
            params = req.get("params") or {}
            name = params.get("name")
            args = params.get("arguments") or {}
            fn = DISPATCH.get(name)
            try:
                text = fn(args) if fn else f"Error: unknown tool '{name}'"
            except Exception as e:  # a bad argument must not kill the stdio loop
                text = f"Error: {e}"
            resp = {
                "jsonrpc": "2.0",
                "id": req_id,
                "result": {"content": [{"type": "text", "text": text}]},
            }
        else:
            if req_id is None:
                continue
            resp = {
                "jsonrpc": "2.0",
                "id": req_id,
                "error": {"code": -32601, "message": f"Method not found: {method}"},
            }
        sys.stdout.write(json.dumps(resp) + "\n")
        sys.stdout.flush()


if __name__ == "__main__":
    main()
