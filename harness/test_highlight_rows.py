"""Gate for context rows the corpus goldens do not reach.

The suite itself is `harness/highlight_rows.test.mjs`. It parses snippets with
the generated parse tables under `web/data/blobs/`, which `./test.sh` checks
for up front, and paints them with the shipped packages.
"""

import unittest

import node_suite


class HighlightRowsTest(unittest.TestCase):
    def test_highlight_rows(self):
        node_suite.assert_passed(self, "highlight_rows.test.mjs", 12)


if __name__ == "__main__":
    unittest.main()
