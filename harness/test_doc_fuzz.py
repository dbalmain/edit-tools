"""Regression tests for the doc fuzzer's accounting and fixture replay.

Each test drives `doc_fuzz.main`, `check_fixtures`, `generate_many`, or
`run_cases`. A helper that restates the rule would stay green if the bug
came back.
"""

from __future__ import annotations

import io
import json
import sys
import tempfile
import unittest
from contextlib import redirect_stdout
from pathlib import Path

import doc_fuzz

# The predicate the generator emits. The true arm needs a direct word child
# whose text contains a newline; `build_word` never produces one.
MULTILINE_WORD = ["multiline", ["t:word"]]


def _contains(value, needle) -> bool:
    if value == needle:
        return True
    if isinstance(value, list):
        return any(_contains(item, needle) for item in value)
    if isinstance(value, dict):
        return any(_contains(item, needle) for item in value.values())
    return False


def _reachable_multiline(case: doc_fuzz.Case) -> bool:
    """Root stmt whose own rule predicates multiline on a newline word.

    The root rule is the one the runtime actually enters. A nested stmt under
    `verbatim` would not.
    """
    root = case.tree["root"]
    if root.get("type") != "stmt":
        return False
    rule = (case.package.get("rules") or {}).get("stmt")
    if not _contains(rule, MULTILINE_WORD):
        return False
    return any(
        kid.get("type") == "word" and "\n" in (kid.get("text") or "")
        for kid in root.get("children") or []
    )


def _leaf_case(source: str) -> doc_fuzz.Case:
    return doc_fuzz.Case(
        width=20,
        package={
            "format": "et-doc-rules/1",
            "indent": 2,
            "comment_gap": 1,
            "blank_cap": 1,
            "rules": {},
        },
        tree={
            "language": "toy",
            "source": source,
            "root": {
                "type": "word",
                "start": 0,
                "end": len(source.encode()),
                "text": source,
            },
        },
    )


class IsolatedFixtures(unittest.TestCase):
    def setUp(self) -> None:
        self._fixtures = doc_fuzz.FIXTURES
        self._invoke = doc_fuzz.invoke_pair
        self._gen = doc_fuzz.generate_many
        self._argv = sys.argv
        self._tmp = tempfile.TemporaryDirectory()
        doc_fuzz.FIXTURES = Path(self._tmp.name)

    def tearDown(self) -> None:
        doc_fuzz.FIXTURES = self._fixtures
        doc_fuzz.invoke_pair = self._invoke
        doc_fuzz.generate_many = self._gen
        sys.argv = self._argv
        self._tmp.cleanup()

    def _run(self, argv: list[str]) -> tuple[int, str]:
        sys.argv = ["doc_fuzz.py", *argv]
        buf = io.StringIO()
        with redirect_stdout(buf):
            rc = doc_fuzz.main()
        return rc, buf.getvalue()


class ExecutionFailureTests(IsolatedFixtures):
    """Finding 4: identical timeouts were MATCH and counted as emitted."""

    def test_matching_timeouts_fail_and_are_not_emitted(self) -> None:
        timeout = doc_fuzz.Run(rc=-1, stdout=b"", stderr="", error="timeout after 10s")

        def fake_pair(tree: Path, width: int, packages: Path):
            return timeout, timeout

        doc_fuzz.invoke_pair = fake_pair
        rc, text = self._run(["--cases", "4", "--seed", "1", "--no-record"])
        self.assertEqual(rc, 1, text)
        self.assertIn("4 EXEC", text)
        self.assertIn("0 MATCH", text)
        self.assertRegex(text, r"\(4 cases, 0 emitted,")

    def test_a_one_sided_timeout_is_not_recorded_as_a_break(self) -> None:
        timeout = doc_fuzz.Run(rc=-1, stdout=b"", stderr="", error="timeout after 10s")
        ok = doc_fuzz.Run(rc=0, stdout=b"ok\n", stderr="", error="")

        def fake_pair(tree: Path, width: int, packages: Path):
            return timeout, ok

        doc_fuzz.invoke_pair = fake_pair
        rc, text = self._run(["--cases", "1", "--seed", "1", "--no-record"])
        self.assertEqual(rc, 1, text)
        self.assertIn("1 EXEC", text)
        self.assertIn("0 new BREAK", text)
        self.assertRegex(text, r"\(1 cases, 0 emitted,")


class FixtureIdentityTests(IsolatedFixtures):
    """Finding 10: any BREAK used to satisfy a saved fixture."""

    def _diverge(
        self,
        rust_out: bytes,
        js_rc: int = 0,
        js_out: bytes = b"",
        js_err: str = "",
    ) -> tuple[doc_fuzz.Run, doc_fuzz.Run]:
        return (
            doc_fuzz.Run(0, rust_out, "", ""),
            doc_fuzz.Run(js_rc, js_out, js_err, ""),
        )

    def test_a_different_break_fails_replay(self) -> None:
        case = _leaf_case("stored-fixture")
        rust, js = self._diverge(b"aaa\n", js_out=b"bbb\n")
        doc_fuzz.write_fixture(case, rust, js, case.origin(), None)

        def fake_pair(tree: Path, width: int, packages: Path):
            return self._diverge(b"aaa\n", js_out=b"ccc\n")

        doc_fuzz.invoke_pair = fake_pair
        bad, notes = doc_fuzz.check_fixtures(1)
        self.assertEqual(bad, 1, notes)

    def test_a_one_sided_refusal_fails_replay(self) -> None:
        case = _leaf_case("stored-fixture")
        rust, js = self._diverge(b"aaa\n", js_out=b"bbb\n")
        doc_fuzz.write_fixture(case, rust, js, case.origin(), None)

        def fake_pair(tree: Path, width: int, packages: Path):
            return self._diverge(b"aaa\n", js_rc=2, js_err="nope")

        doc_fuzz.invoke_pair = fake_pair
        bad, notes = doc_fuzz.check_fixtures(1)
        self.assertEqual(bad, 1, notes)

    def test_the_stored_failure_still_passes(self) -> None:
        case = _leaf_case("stored-fixture")
        rust, js = self._diverge(b"aaa\n", js_out=b"bbb\n")
        doc_fuzz.write_fixture(case, rust, js, case.origin(), None)

        def fake_pair(tree: Path, width: int, packages: Path):
            return rust, js

        doc_fuzz.invoke_pair = fake_pair
        bad, notes = doc_fuzz.check_fixtures(1)
        self.assertEqual(bad, 0, notes)

    def test_a_known_origin_with_a_different_break_is_new(self) -> None:
        # The saved case replays as the reviewed failure. The generated case
        # shares that origin but breaks differently. Origin membership alone
        # used to count it as known.
        stored = _leaf_case("stored-fixture")
        generated = _leaf_case("generated-case")
        old_rust, old_js = self._diverge(b"old-rust\n", js_out=b"old-js\n")
        new_rust, new_js = self._diverge(b"new-rust\n", js_out=b"new-js\n")
        doc_fuzz.write_fixture(stored, old_rust, old_js, generated.origin(), None)

        def fake_pair(tree: Path, width: int, packages: Path):
            data = json.loads(tree.read_text(encoding="utf-8"))
            if data.get("source") == "stored-fixture":
                return old_rust, old_js
            return new_rust, new_js

        doc_fuzz.invoke_pair = fake_pair
        doc_fuzz.generate_many = lambda seed, count: [generated]
        rc, text = self._run(["--cases", "1", "--seed", "1", "--no-record"])
        self.assertEqual(rc, 1, text)
        self.assertIn("1 new BREAK", text)


class MultilineReachabilityTests(unittest.TestCase):
    """The true arm of `multiline` on `t:word` has to be generable."""

    def test_a_generated_stmt_can_take_the_true_arm(self) -> None:
        found = None
        scanned = 0
        for seed in range(40):
            for case in doc_fuzz.generate_many(seed, 40):
                scanned += 1
                if _reachable_multiline(case):
                    found = case
                    break
            if found is not None:
                break
        self.assertIsNotNone(found, f"no multiline word in {scanned} cases")
        assert found is not None
        rust, js = doc_fuzz.run_cases([found], 1)[0]
        self.assertEqual(rust.error, "", rust.stderr)
        self.assertEqual(js.error, "", js.stderr)
        self.assertEqual(rust.rc, 0, rust.stderr)
        self.assertEqual(js.rc, 0, js.stderr)
        self.assertEqual(rust.stdout, js.stdout)
        self.assertIn(b"\n", rust.stdout)


if __name__ == "__main__":
    unittest.main()
