"""The wheel-only fetch decides its inputs before it compiles anything.

The comparison itself is a C program checked against a real wheel (see the
PHP done-note). These tests cover the choices that program never sees: which
header layout, which wheel, which repository, which binding symbol.
"""

import tempfile
import unittest
from pathlib import Path

import ts_grammars as tg


PHP_BINDING = """\
static PyObject* _binding_language_php(PyObject *Py_UNUSED(self), PyObject *Py_UNUSED(args)) {
    return PyCapsule_New(tree_sitter_php(), "tree_sitter.Language", NULL);
}

static PyObject* _binding_language_php_only(PyObject *Py_UNUSED(self), PyObject *Py_UNUSED(args)) {
    return PyCapsule_New(tree_sitter_php_only(), "tree_sitter.Language", NULL);
}

static PyMethodDef methods[] = {
    {"language_php", _binding_language_php, METH_NOARGS, ""},
    {"language_php_only", _binding_language_php_only, METH_NOARGS, ""},
    {NULL, NULL, 0, NULL}
};
"""


class WheelFetchTests(unittest.TestCase):
    def test_header_abi_follows_the_struct_the_compiler_sees(self):
        cases = {
            15: "struct TSLanguage {\n  uint32_t abi_version;\n  const TSStateId *primary_state_ids;\n};",
            14: "struct TSLanguage {\n  uint32_t version;\n  const TSStateId *primary_state_ids;\n};",
            13: "struct TSLanguage {\n  uint32_t version;\n  const TSLexMode *lex_modes;\n};",
        }
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        root = Path(tmp.name)
        for abi, body in cases.items():
            path = root / f"{abi}.h"
            # A comment naming a newer field must not promote an older struct.
            path.write_text(f"/* abi_version primary_state_ids */\n{body}\n")
            self.assertEqual(tg.header_abi(path), abi)

    def test_repository_url_uses_project_metadata_then_the_org_fallback(self):
        info = {"project_urls": {"Homepage": "https://github.com/tree-sitter/tree-sitter-php"}}
        self.assertEqual(
            tg.repo_urls_from_info(info),
            [
                "https://github.com/tree-sitter/tree-sitter-php",
                "https://github.com/tree-sitter-grammars/tree-sitter-php",
            ],
        )
        home = {"home_page": "https://github.com/example/grammar.git"}
        self.assertEqual(tg.repo_urls_from_info(home)[0], "https://github.com/example/grammar")
        with self.assertRaises(tg.GrammarError):
            tg.repo_urls_from_info({})

    def test_wheel_prefers_the_host_libc_and_rejects_other_machines(self):
        urls = [
            {"packagetype": "bdist_wheel", "filename": "g-0.25.2-cp310-abi3-musllinux_1_2_x86_64.whl"},
            {"packagetype": "bdist_wheel", "filename": "g-0.25.2-cp310-abi3-manylinux2014_x86_64.whl"},
            {"packagetype": "bdist_wheel", "filename": "g-0.25.2-cp310-abi3-manylinux2014_aarch64.whl"},
            {"packagetype": "sdist", "filename": "g-0.25.2.tar.gz"},
        ]
        glibc = tg.choose_wheel(urls, system="linux", machine="x86_64", glibc=True)
        musl = tg.choose_wheel(urls, system="linux", machine="x86_64", glibc=False)
        self.assertIn("manylinux", glibc["filename"])
        self.assertIn("musllinux", musl["filename"])
        with self.assertRaises(tg.GrammarError):
            tg.choose_wheel(urls, system="linux", machine="riscv64", glibc=True)

    def test_binding_exports_and_scanner_stubs_come_from_the_sources(self):
        exports = tg.binding_exports(PHP_BINDING)
        self.assertEqual(
            exports,
            {
                "tree_sitter_php": "language_php",
                "tree_sitter_php_only": "language_php_only",
            },
        )
        stubs = tg.scanner_stubs(
            "void *tree_sitter_php_only_external_scanner_create(void);\n"
            "void tree_sitter_php_only_external_scanner_destroy(void *);\n"
            "bool tree_sitter_php_only_external_scanner_scan(void *, TSLexer *, const bool *);\n"
        )
        self.assertIn(
            "void * tree_sitter_php_only_external_scanner_create(void) { return 0; }",
            stubs,
        )
        self.assertIn(
            "void tree_sitter_php_only_external_scanner_destroy(void *) {  }",
            stubs,
        )
        self.assertIn(
            "bool tree_sitter_php_only_external_scanner_scan(void *, TSLexer *, const bool *) { return 0; }",
            stubs,
        )
        self.assertIsNone(tg.scanner_stubs("int tree_sitter_php_only(void) { return 0; }\n"))


if __name__ == "__main__":
    unittest.main()
