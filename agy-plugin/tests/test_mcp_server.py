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


if __name__ == "__main__":
    unittest.main()
