"""`ts_check_all.py`'s handling of unported scanners and failed targets.

Two failures this guards against. A grammar whose scanner is deliberately
unported (Perl) used to fail the transcode step, and any transcode failure
skipped every tree comparison in the run, so one guest of markdown's took the
whole check down and exited 1 having compared nothing. And a guard that only
`gen.py` applied, skipping any scanner without a `.svm`, let a scanner that lost
its port vanish from the web build silently.
"""

import contextlib
import io
import os
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path
from types import SimpleNamespace
from unittest import mock

sys.path.insert(0, str(Path(__file__).resolve().parent))
import ts_check_all  # noqa: E402
import ts_grammars as tg  # noqa: E402

HARNESS = Path(__file__).resolve().parent


def run_main(*argv: str) -> tuple[int, str]:
    out = io.StringIO()
    with mock.patch.object(sys, "argv", ["ts_check_all.py", *argv]), \
            contextlib.redirect_stdout(out), contextlib.redirect_stderr(out):
        code = ts_check_all.main()
    return code, out.getvalue()


class CheckAllTest(unittest.TestCase):
    def test_declared_unported_scanner_is_skipped_not_failed(self):
        # The real script: `bootstrap()` re-execs under uv with every grammar.
        proc = subprocess.run(
            [str(HARNESS / "ts_check_all.py"), "--language", "perl"],
            capture_output=True, text=True, env={**os.environ, "GIT_TERMINAL_PROMPT": "0"},
        )
        text = proc.stdout + proc.stderr
        self.assertEqual(proc.returncode, 0, text)
        self.assertIn("perl         skipped --", text)
        self.assertIn("0/1 languages byte-identical, 1 skipped (perl)", text)

    def test_a_failed_guest_does_not_stop_the_hosts_comparison(self):
        def transcode(target, m, out):
            if target.name == "json":
                return "failed", "json: transcode failed"
            return "built", ""

        checked = []

        def check(name, out, injections, secondaries):
            checked.append(name)
            return []

        # Transcoding and checking are stubbed, so no grammar has to be
        # importable and the uv re-exec in `bootstrap()` is not needed.
        with mock.patch.object(ts_check_all.mf, "bootstrap", ts_check_all.mf.load_all), \
                mock.patch.object(ts_check_all, "transcode", transcode), \
                mock.patch.object(ts_check_all, "check", check):
            code, text = run_main("--language", "markdown")
        self.assertEqual(code, 1, text)
        self.assertEqual(checked, ["markdown"])
        self.assertIn("json: transcode failed", text)


class ScannerPlanTest(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        root = Path(tmp.name)
        self.src = root / "src"
        self.src.mkdir()
        self.scanners = root / "scanners"
        self.scanners.mkdir()
        patch = mock.patch.object(tg, "SCANNERS", self.scanners)
        patch.start()
        self.addCleanup(patch.stop)

    def plan(self, reason=""):
        return tg.scanner_plan("x", SimpleNamespace(scanner_unported_reason=reason), self.src)

    def test_no_scanner(self):
        self.assertEqual(self.plan(), ("none", None))

    def test_ported(self):
        (self.src / "scanner.c").write_text("")
        (self.scanners / "x.svm").write_bytes(b"")
        self.assertEqual(self.plan(), ("ported", self.scanners / "x.svm"))

    def test_unported_without_declaration_fails(self):
        (self.src / "scanner.c").write_text("")
        with self.assertRaisesRegex(tg.ScannerPlanError, "no ported x.svm"):
            self.plan()

    def test_declared_unported_skips(self):
        (self.src / "scanner.c").write_text("")
        self.assertEqual(self.plan("not yet"), ("unported", "not yet"))

    def test_declaration_left_after_the_port_lands_fails(self):
        (self.src / "scanner.c").write_text("")
        (self.scanners / "x.svm").write_bytes(b"")
        with self.assertRaisesRegex(tg.ScannerPlanError, "x.svm exists"):
            self.plan("not yet")

    def test_declaration_without_a_scanner_fails(self):
        with self.assertRaisesRegex(tg.ScannerPlanError, "no external scanner"):
            self.plan("not yet")


if __name__ == "__main__":
    unittest.main()
