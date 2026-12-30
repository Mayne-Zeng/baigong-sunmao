"""Exercise context selection without contacting an engine."""
import os
import unittest
from unittest.mock import patch

from local_docker import local_docker


class LocalDockerTest(unittest.TestCase):
    @patch("subprocess.check_output")
    def test_remote_and_conflicting_endpoints(self, inspect):
        for endpoint, host in [
            ("ssh://example.invalid", ""),
            ("tcp://127.0.0.1:2375", "unix:///local.sock"),
            ("unix:///selected.sock", "unix:///other.sock"),
            ("unix://relative.sock", ""),
            ("unix:///", ""),
        ]:
            inspect.return_value = endpoint
            with self.subTest(endpoint=endpoint, host=host), patch.dict(
                os.environ, DOCKER_CONTEXT="test", DOCKER_HOST=host
            ):
                with self.assertRaises(SystemExit):
                    local_docker()
                self.assertEqual(inspect.call_args.args[0][:3], ["docker", "context", "inspect"])

    @patch("subprocess.check_output", return_value="unix:///local.sock\n")
    def test_local_socket_is_pinned(self, inspect):
        with patch.dict(os.environ, DOCKER_CONTEXT="test", DOCKER_HOST="unix:///local.sock"):
            argv, env = local_docker()
            self.assertEqual(argv, ["docker", "--host", "unix:///local.sock"])
            self.assertNotIn("DOCKER_CONTEXT", env)
            self.assertNotIn("DOCKER_HOST", env)
            self.assertEqual(os.environ["DOCKER_CONTEXT"], "test")


if __name__ == "__main__":
    unittest.main()
