# flat-dotted-csv

[![make.fun · u-bryanphan-fastest-nested-json-flattener-to-dotted-edb791ce](https://make.fun/badge/u-bryanphan-fastest-nested-json-flattener-to-dotted-edb791ce.svg)](https://make.fun/bounty/u-bryanphan-fastest-nested-json-flattener-to-dotted-edb791ce?utm_source=github&utm_medium=readme&utm_campaign=u-bryanphan-fastest-nested-json-flattener-to-dotted-edb791ce)
[![rank](https://make.fun/badge/u-bryanphan-fastest-nested-json-flattener-to-dotted-edb791ce/Hambaliii/flat-dotted-csv-02/rank.svg)](https://make.fun/bounty/u-bryanphan-fastest-nested-json-flattener-to-dotted-edb791ce/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=u-bryanphan-fastest-nested-json-flattener-to-dotted-edb791ce)
[![reward](https://make.fun/badge/u-bryanphan-fastest-nested-json-flattener-to-dotted-edb791ce/Hambaliii/flat-dotted-csv-02/reward.svg)](https://make.fun/bounty/u-bryanphan-fastest-nested-json-flattener-to-dotted-edb791ce?utm_source=github&utm_medium=readme&utm_campaign=u-bryanphan-fastest-nested-json-flattener-to-dotted-edb791ce)

Entry for the make.fun bounty [Fastest Nested JSON Flattener to Dotted CSV](https://make.fun/bounty/u-bryanphan-fastest-nested-json-flattener-to-dotted-edb791ce).

Flattens a JSON array of row objects into a CSV table with dotted column
names. Node 22, standard library only, no network. Deterministic output.

## What it does

The input is a JSON array whose items are objects (rows). Each row is
flattened recursively: a field holding a plain object is replaced by that
object's fields, and a leaf field's column name is its keys joined with `.`.
Column identity is the joined dotted name, so `{"a.b": 1}` and
`{"a": {"b": 2}}` land in the same column `a.b`.

The output is a CSV file:

- First line: the header — every leaf column name across all rows, once
  each, sorted by JavaScript's default string order (UTF-16 code units,
  whole names compared, dots included).
- Then one line per input row, in input order: the row's cell for each
  column in header order, or empty when the row has no value there.
- Every line ends with a single LF, including the last. Input `[]`
  produces a file containing one LF. With no columns, the output is an
  empty header line plus one empty line per row.

Cell forms:

- string: its decoded text
- number: the input token verbatim
- `true` / `false`: as written
- `null`: empty cell (the column still exists)
- array: its compact JSON text (inter-token whitespace removed)
- missing: empty

An empty object `{}` contributes no column. CSV quoting: a field (header
names included) is wrapped in double quotes exactly when it contains `,`,
`"`, LF, or CR, with inner `"` doubled. No other field is quoted — not
empty fields, not space/tab-padded ones. Fields are joined with `,`.
No BOM.

## How it works

The input is read once as a `Buffer`. Two front-ends produce the same
per-row leaf triples `(columnId, cellText, kind)`; everything after leaf
collection is shared. The front-end is chosen by input byte length:

- **Scanner front-end** (length ≤ 1,500,000): a single index-based pass
  over the bytes with numeric byte comparisons. Whitespace bytes
  (32/9/10/13) are skipped. String tokens are located with `indexOf`
  jumps to the next quote/backslash; unescaped strings decode as one
  UTF-8 slice, escaped strings decode escape by escape (`\uXXXX` via
  manual hex decoding, surrogate pairs combining naturally). Decoded
  keys are cached in a `Map` keyed by the raw inner text, so repeated
  keys decode once. Numbers are sliced verbatim. Arrays are scanned to
  the matching `]` (tracking string state and bracket depth) while
  dropping whitespace bytes outside strings, copying the runs between
  them verbatim.
- **Parse front-end** (length > 1,500,000): `JSON.parse` the UTF-8
  text, then walk each row object recursively with `for..in`. A nested
  plain object recurses; a leaf records its cell: string as-is,
  number via `String(value)`, booleans as written, `null` as empty,
  array via `JSON.stringify(value)`.

Shared machinery:

- **Trie columns.** Columns live in a trie keyed by key segments:
  descending with a key splits it on `.`, so dotted keys and nested
  paths land on the same node. Each node stores its full dotted name
  (built once at creation) and a column id assigned on first leaf use.
  If the same column is produced twice within one row (a dotted-key /
  nested-path collision), the later value overwrites the earlier triple.
  Each leaf is tagged with a kind: 0 = never quoted (number, boolean,
  null-empty), 1 = string, 2 = array.
- **Comma-run emit.** Column names are sorted with the default sort and
  each column id is mapped to its rank. The header is emitted, then per
  row the triples are sorted by rank and written with comma runs:
  leading commas for the first cell's rank, the gaps between successive
  cells, and trailing commas up to the column count. A cell is quoted
  only when a single regex test finds `,`, `"`, LF, or CR (kind 0 cells
  skip the test entirely); quotes are doubled when quoting. Comma runs
  are cached and reused across rows. Output lines are assembled in an
  array, joined once, and written with one `writeFileSync`.

## Input/output contract

- Input: the only `.in` file in the input directory — env
  `MAKEFUN_INPUT_DIR` if set, else `/input`. Valid JSON (RFC 8259),
  UTF-8, no BOM, at most 4 MiB. Top level is an array of objects;
  nesting at most 32 levels; keys are never empty and never repeat
  within an object; number tokens and array contents are already in
  `JSON.stringify` form (apart from inter-token whitespace inside
  arrays). The program relies on these guarantees and does not
  re-validate them.
- Output: `<id>.out` in the output directory — env
  `MAKEFUN_OUTPUT_DIR` if set, else `/output` — where `<id>` is the
  input filename without the `.in` suffix.
- stdin/stdout are not used.

## How to run

```sh
node main.ts
```

`main.ts` is a one-line import of `main.mjs`, which holds the whole
program. To run against local directories:

```sh
MAKEFUN_INPUT_DIR=/path/to/in MAKEFUN_OUTPUT_DIR=/path/to/out node main.ts
```
