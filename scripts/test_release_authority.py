"""Integration checks for server-side serialization and durable version allocation."""
import base64
import json
import os
from pathlib import Path
import secrets
import subprocess
import sys
import tempfile
import time
import unittest
import zlib

SERVER = Path(__file__).with_name("release_authority_server.py")


@unittest.skipUnless(os.name == "posix", "Server authority requires Linux flock")
class AuthorityTests(unittest.TestCase):
    def setUp(self):
        self.directory = tempfile.TemporaryDirectory(prefix="minitv-authority-test-")
        self.environment = {**os.environ, "MINITV_AUTHORITY_BASE": self.directory.name}
        self.tokens = []

    def rpc(self, payload):
        encoded = base64.urlsafe_b64encode(zlib.compress(json.dumps(payload).encode())).decode()
        output = subprocess.check_output([sys.executable, str(SERVER), "request", encoded], env=self.environment, text=True)
        return json.loads(output)

    def acquire(self, hint="v2026.12.11.1", **extra):
        token = secrets.token_hex(16)
        self.tokens.append(token)
        self.rpc({"action": "acquire", "token": token, "wait": 5, "hint": hint,
                  "meta": {"target": "test"}, **extra})
        return token

    def wait(self, token, state):
        deadline = time.monotonic() + 8
        while time.monotonic() < deadline:
            result = self.rpc({"action": "poll", "token": token})
            if result.get("state") == state:
                return result
            time.sleep(0.1)
        self.fail(f"Lease did not reach {state}: {result}")

    def release(self, token):
        self.rpc({"action": "release", "token": token})
        self.wait(token, "released")

    def tearDown(self):
        for token in self.tokens:
            state = self.rpc({"action": "poll", "token": token})
            if state.get("state") in ("holding", "waiting"):
                self.release(token)
        self.directory.cleanup()

    def test_serialization_and_no_version_reuse(self):
        first = self.acquire()
        self.assertEqual(self.wait(first, "holding")["version"], "v2026.12.11.1")
        second = self.acquire()
        self.assertEqual(self.rpc({"action": "poll", "token": second})["state"], "waiting")
        self.assertTrue(self.rpc({"action": "status"})["lock"]["held"])
        self.release(first)
        self.assertEqual(self.wait(second, "holding")["version"], "v2026.12.11.2")
        self.release(second)
        third = self.acquire("v2026.12.11.10")
        self.assertEqual(self.wait(third, "holding")["version"], "v2026.12.11.10")
        self.rpc({"action": "record", "token": third, "record": {
            "version": "v2026.12.11.10", "target": "test", "status": "published", "sha": "abc"}})
        self.release(third)
        fourth = self.acquire()
        self.assertEqual(self.wait(fourth, "holding")["version"], "v2026.12.11.11")

    def test_cancelled_ci_process_releases_lock(self):
        process = subprocess.Popen([sys.executable, "-c", "import time; time.sleep(60)"])
        try:
            token = self.acquire(local_pid=process.pid)
            self.wait(token, "holding")
            process.terminate()
            process.wait(timeout=5)
            self.wait(token, "released")
            self.assertFalse(self.rpc({"action": "status"})["lock"]["held"])
            self.assertEqual(self.rpc({"action": "status"})["records"][0]["status"], "interrupted")
        finally:
            if process.poll() is None:
                process.terminate()
                process.wait(timeout=5)

    def test_rollback_does_not_allocate_a_version(self):
        token = self.acquire(reserve=False)
        self.assertIsNone(self.wait(token, "holding")["version"])
        self.assertEqual(self.rpc({"action": "status"})["records"], [])


if __name__ == "__main__":
    unittest.main()
