import subprocess
import tempfile
from pathlib import Path
import io
import sys
import unittest
from unittest.mock import patch

from scripts import verify as v


class Checks(unittest.TestCase):
    def test_map(self):
        self.assertEqual(v.plan([]), [])
        self.assertEqual(v.plan(["docs/x.md"]), ["privacy"])
        self.assertIn("backend", v.plan(["fixtures/x"]))
        self.assertIn("lint", v.plan(["backend/x"]))
        self.assertIn("ui-build", v.plan(["frontend/x"]))
        self.assertIn("gpu", v.plan(["compose.yaml"]))
        for files in [["other"], ["backend/x", "frontend/y"]]:
            self.assertEqual(v.plan(files), list(v.CHECKS))

    def test_execution(self):
        with patch.dict(
            v.CHECKS,
            {
                "bad": (".", [sys.executable, "-c", "raise ValueError('example')"]),
                "absent": (".", ["missing-magpie-tool"]),
            },
        ):
            self.assertEqual(v.run("bad", True)["status"], "planned")
            self.assertEqual(v.run("absent")["status"], "unavailable")
            result = v.run("bad")
            self.assertEqual(result["status"], "failed")
            self.assertIn("example", result["diagnostic"])
            (v.ROOT / result["log"]).unlink()

    def test_scope_and_exit(self):
        with (
            tempfile.TemporaryDirectory() as d,
            patch.object(v, "ROOT", Path(d)),
            patch.object(
                sys, "argv", ["verify", "--changed", "--base", "HEAD", "--json"]
            ),
            patch.object(sys, "stdout", io.StringIO()),
        ):

            def git(*args):
                subprocess.run(["git", *args], cwd=d, check=True, capture_output=True)

            git("init")
            (Path(d) / "a").write_text("one")
            git("add", "a")
            git(
                "-c",
                "user.name=Fixture",
                "-c",
                "user.email=fixture",
                "-c",
                "commit.gpgsign=false",
                "commit",
                "-m",
                "base",
            )
            self.assertEqual(v.main(), 1)
            (Path(d) / "b").write_text("two")
            git("add", "b")
            (Path(d) / "a").write_text("edit")
            (Path(d) / "c").write_text("three")
            self.assertEqual(v.paths("HEAD"), ({"a", "b", "c"}, {"a", "c"}))
            with patch.object(v, "run", return_value={"status": "success"}):
                self.assertEqual(v.main(), 1)
                git("add", "a", "c")
                self.assertEqual(v.main(), 0)
            with patch.object(v, "run", return_value={"status": "failed"}):
                self.assertEqual(v.main(), 1)
