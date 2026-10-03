# Done: U+FEFF and whitespace parity in the JS tree paths

## Root causes

1. **`harness/ts_doc.mjs`'s decoder** (`new TextDecoder("utf-8", { fatal: true
   })`) stripped a leading U+FEFF, where Python's `bytes.decode("utf-8")` keeps
   it. Used in `parseDoc` (whole source) and `convert` (leaf text), both live
   via `web/js/lang.js:138`. Fix: `ignoreBOM: true`, same as `ea4e8a5`.

2. **`harness/ts_inject.mjs` and `harness/injection.py` disagreed on what
   counts as whitespace** between an info string's words:
   - Python's `str.split()` treats U+001C-U+001F and U+0085 as whitespace; JS's
     `\s` does not.
   - JS's `\s` treats U+FEFF as whitespace; Python's `str.split()` does not.
   - `ignoreBOM` alone does not fix the BOM case (verified): it just moves
     where the character gets lost, from the decoder to the split regex.

## The whitespace rule chosen, and why

CommonMark's "Unicode whitespace character": the Unicode **Zs** general
category, plus tab/LF/FF/CR (U+0009/U+000A/U+000C/U+000D) -- **not** vertical
tab, not U+001C-U+001F, not U+0085, not U+FEFF. This is the fenced-code-block
info-string authority the brief suggested checking, and it is strictly
narrower than both runtimes' built-in notion, so implementing it in both
places is the only way to make them agree rather than just moving the
disagreement.

Implemented as a literal character class rather than a category lookup in
either language (`WORD_RE` in `ts_inject.mjs`/`parse_wasm.js`, `_WORD_RE` in
`injection.py`), since the member set is small and fixed:
`[\t\n\f\r    -   　]`. Verified exhaustively
against both runtimes' native notions (`str.isspace()` / JS `\s`) by scanning
every code point 0..0x110000.

## Other sites found

- **`harness/parse_wasm.js`'s `regionFor`** (`--check`'s wasm control arm) had
  the identical `\s+` info-string bug. One-line fix, same `WORD_RE`. Its
  `src` is read via `fs.readFileSync(path, "utf8")`, which (unlike
  `TextDecoder`) does *not* strip a leading BOM, so only the split needed
  fixing there, not a decoder.
- **`runtime-js/bundle.js`**'s `format()` built a fresh default `TextDecoder()`
  as the formatter's leaf decoder -- same BOM-strip bug as `ts_doc.mjs`,
  reachable for the first leaf of a document opening with a BOM. Fixed with
  `ignoreBOM: true`.
- **`web/js/markdown.js`** and **`web/js/host.js`** each have a
  module-level `new TextDecoder()` used to decode byte slices starting at
  position 0 of their own subarray (`host.js`'s `sliceToByte` re-encodes
  `text` and decodes a byte-offset prefix of it; `markdown.js`'s decoder
  slices table cells and other ranges). Same shape, same one-line fix.
- **Not touched, and not the same shape:** `harness/lang_parse.test.mjs:27`'s
  `new TextDecoder()` is a test stub for an unrelated gate (flag resolution),
  not a real decode path. `harness/test_prose.py:534`'s `line.split(" ")[0]`
  is unrelated prose-edge classification, not info-string routing.

## Tests

- `harness/ts_doc_bom.test.mjs` (+ `test_ts_doc_bom.py` wrapper): drives the
  real `parseDoc`/`convert` against the real markdown parse table and the real
  formatter (`runtime-js/bundle.js`), on both reported repros.
- `harness/test_injection_whitespace.py`: drives the real
  `injection.region_for` and, through `harness/probe_injection_words.mjs` (a
  synthetic one-site doc, no grammar table needed), the real
  `ts_inject.mjs` `pendingGuests`/`regionFor` path, and requires them to
  agree, for: a leading BOM, U+001C, U+0085, U+00A0 (the Zs positive
  control), and plain `json` (the "still injects" positive control).

Total: 2 new `.test.mjs` cases + 5 new Python parity cases = 6 new tests
(matches the +6 in the gate count below).

## Mutation results

- Reverting `ts_doc.mjs`'s `ignoreBOM: true` → both `ts_doc_bom.test.mjs`
  cases go red (whole-source: `source` mismatch; leaf: BOM silently dropped
  from the heading's text).
- Reverting `ts_inject.mjs`'s `WORD_RE` split (back to `.split(/\s+/)`) and
  `injection.py`'s `_WORD_RE.findall` (back to `.split()`) together → 3 of 5
  `test_injection_whitespace.py` cases go red (BOM, U+001C, U+0085); the NBSP
  and plain-`json` controls stay green, as expected since both runtimes
  already agreed on those.

## Before/after counts

`./test.sh` exit 0, zero warnings, both runs. Rust (8+142+142+22+28 across 5
binaries), the three standalone `node --test` runs (113/11/19), and every
corpus/probe count (JSON corpus, injection tree parity 24/24, secondary
grammar 3747/3747, gate 3's 423 references / 1207 destructive / 9447
adversarial, prose projection's 5672 paragraphs) are byte-for-byte identical
before and after. Only the Python `unittest discover` count moved:

- Before (base `d85f344`): `Ran 292 tests ... OK`
- After (this branch): `Ran 298 tests ... OK`

+6, matching the 6 new test cases above. No drop anywhere.

## Divergences from the brief

- **Worktree seeding.** The brief says "`web/data/blobs` is seeded", but the
  blobs were actually present flat at `web/data/*.blob.json`, with no
  `web/data/blobs/` directory. `test.sh` and `probe_injection_parity.py`
  both hard-require the subdirectory. I symlinked `web/data/blobs/*.blob.json`
  → `../*.blob.json` to match what the gates expect; this is gitignored and
  not part of the commit. Worth fixing in whatever seeds future `bom`-style
  worktrees.
- Everything else matched the brief; no disagreement with the stated
  diagnosis. The "whitespace sets differ elsewhere" claim (Python has
  U+001C-U+001F/U+0085 that JS lacks; JS has U+FEFF that Python lacks) was
  verified exhaustively (scanned all 0x110000 code points against
  `str.isspace()` and JS `/\s/`) and is exactly right.
