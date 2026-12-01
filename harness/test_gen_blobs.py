"""`web/gen.py`'s blob step: what it skips, what fails the build, what it deletes.

It used to skip every grammar whose scanner had no `.svm` and log a failed
transcode without failing, so a grammar could drop out of the web build with
`gen.py` exiting 0. The blob from an earlier run stayed on disk, and
`ts_injections.config` lists whatever blobs are on disk, so the page went on
routing fences to a stale table.
"""

import contextlib
import importlib.util
import io
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path
from types import SimpleNamespace
from unittest import mock

ROOT = Path(__file__).resolve().parent.parent
_spec = importlib.util.spec_from_file_location("web_gen", ROOT / "web" / "gen.py")
gen = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(gen)


class BlobsTest(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        root = Path(tmp.name)
        self.src = root / "src"
        self.src.mkdir()
        (self.src / "scanner.c").write_text("")
        self.scanners = root / "scanners"
        self.scanners.mkdir()
        self.blob = root / "data" / "blobs" / "x.blob.json"
        self.blob.parent.mkdir(parents=True)
        self.blob.write_text("{}")  # left by an earlier run
        for patch in (
            mock.patch.object(gen, "DATA", root / "data"),
            mock.patch.object(gen.tg, "SCANNERS", self.scanners),
            mock.patch.object(gen.tg, "src_of", lambda *a: self.src),
            mock.patch.object(gen.mf, "grammar_targets", lambda manifests: {
                "x": SimpleNamespace(source_language="x", grammar_symbol="language")}),
        ):
            patch.start()
            self.addCleanup(patch.stop)

    def blobs(self, reason="", returncode=0):
        manifests = {"x": SimpleNamespace(scanner_unported_reason=reason)}
        done = subprocess.CompletedProcess([], returncode, "", "boom")
        with mock.patch.object(gen.subprocess, "run", return_value=done), \
                contextlib.redirect_stdout(io.StringIO()), \
                contextlib.redirect_stderr(io.StringIO()):
            return gen.blobs(manifests)

    def test_scanner_without_port_or_declaration_fails_and_drops_the_stale_blob(self):
        built, failures = self.blobs()
        self.assertEqual(built, set())
        self.assertEqual(len(failures), 1)
        self.assertIn("no ported x.svm", failures[0])
        self.assertFalse(self.blob.exists())

    def test_declared_unported_scanner_is_skipped_and_drops_the_stale_blob(self):
        built, failures = self.blobs(reason="not yet")
        self.assertEqual((built, failures), (set(), []))
        self.assertFalse(self.blob.exists())

    def test_failed_transcode_fails_and_drops_the_stale_blob(self):
        (self.scanners / "x.svm").write_bytes(b"")
        built, failures = self.blobs(returncode=1)
        self.assertEqual(built, set())
        self.assertEqual(len(failures), 1)
        self.assertIn("transcode failed", failures[0])
        self.assertFalse(self.blob.exists())

    def test_ported_scanner_builds(self):
        (self.scanners / "x.svm").write_bytes(b"")
        built, failures = self.blobs()
        self.assertEqual((built, failures), ({"x"}, []))


if __name__ == "__main__":
    sys.exit(unittest.main())
