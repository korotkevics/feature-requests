import json
import os
import sys
import tempfile
import unittest
from unittest.mock import patch

sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "server")))
import mcp_server  # noqa: E402


class TestMcpServer(unittest.TestCase):
    def test_load_config_reads_dotfile(self):
        with tempfile.TemporaryDirectory() as tmp:
            cfg_path = os.path.join(tmp, ".feature-requests.json")
            with open(cfg_path, "w", encoding="utf-8") as f:
                json.dump({"project": "alpha", "apiUrl": "http://127.0.0.1:8120/api/requests/"}, f)
            prev_cwd = os.getcwd()
            try:
                os.chdir(tmp)
                api_url, project = mcp_server._load_config()
                self.assertEqual(api_url, "http://127.0.0.1:8120/api/requests")
                self.assertEqual(project, "alpha")
            finally:
                os.chdir(prev_cwd)

    def test_tool_requests_get_next_batch_passes_project(self):
        with patch.object(mcp_server, "_requests_http_request", return_value={"selected": []}) as mock_http:
            res = mcp_server.tool_requests_get({"view": "next-batch", "project": "demo-app"})
            mock_http.assert_called_once_with("next-batch", params={"project": "demo-app"})
            self.assertIn("selected", res)

    def test_tool_requests_get_accuracy_passes_project(self):
        with patch.object(mcp_server, "_requests_http_request", return_value={"total": 3}) as mock_http:
            res = mcp_server.tool_requests_get({"view": "accuracy", "project": "demo-app"})
            mock_http.assert_called_once_with("accuracy", params={"project": "demo-app"})
            self.assertIn("total", res)

    def test_tool_requests_create_requires_feature_and_includes_project(self):
        self.assertIn("Error", mcp_server.tool_requests_create({"feature": "   "}))
        with patch.object(mcp_server, "_requests_http_request", return_value={"id": 1}) as mock_http:
            mcp_server.tool_requests_create({"feature": "Home / Banner", "project": "demo-app", "parallelizable": False})
            mock_http.assert_called_once_with(
                method="POST",
                payload={"feature": "Home / Banner", "project": "demo-app", "parallelizable": False},
            )

    def test_tool_requests_advance_and_hold(self):
        with patch.object(mcp_server, "_requests_http_request", return_value={"status": "COMPLETED"}) as mock_http:
            mcp_server.tool_requests_advance({"id": 5, "feedback": "Done"})
            mock_http.assert_called_once_with("5/advance", method="POST", payload={"feedback": "Done"})

        with patch.object(mcp_server, "_requests_http_request", return_value={"onHold": True}) as mock_http:
            mcp_server.tool_requests_hold({"id": 5, "on_hold": True})
            mock_http.assert_called_once_with("5/hold", method="POST", payload={"onHold": True})

    def test_load_config_warns_on_invalid_json(self):
        import io
        with tempfile.TemporaryDirectory() as tmp:
            with open(os.path.join(tmp, ".feature-requests.json"), "w") as f:
                f.write("{bad")
            prev = os.getcwd()
            err = io.StringIO()
            try:
                os.chdir(tmp)
                with patch("sys.stderr", err):
                    _, project = mcp_server._load_config()
            finally:
                os.chdir(prev)
        self.assertIsNone(project)
        self.assertIn("invalid", err.getvalue())

    def test_main_replies_parse_error_on_malformed_line(self):
        import io
        out = io.StringIO()
        with patch("sys.stdin", io.StringIO("{not json\n")), patch("sys.stdout", out):
            mcp_server.main()
        self.assertEqual(json.loads(out.getvalue())["error"]["code"], -32700)

    def test_advance_passes_verify(self):
        with patch.object(mcp_server, "_requests_http_request", return_value={}) as mock_http:
            mcp_server.tool_requests_advance({"id": 5, "verify": True})
            mock_http.assert_called_once_with("5/advance", method="POST", payload={"verify": True})

    def test_main_survives_bad_tool_argument(self):
        import io
        line = json.dumps({"jsonrpc": "2.0", "id": 1, "method": "tools/call",
                           "params": {"name": "requests_create", "arguments": {"feature": 123}}})
        out = io.StringIO()
        with patch("sys.stdin", io.StringIO(line + "\n")), patch("sys.stdout", out):
            mcp_server.main()
        self.assertIn("Error:", json.loads(out.getvalue())["result"]["content"][0]["text"])


if __name__ == "__main__":
    unittest.main()
