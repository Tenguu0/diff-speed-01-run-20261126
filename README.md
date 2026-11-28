# Diff two texts faster — a faster drop-in for makefun-diff 1.0.0

[![make.fun competition](https://make.fun/badge/diff-speed-01-run-20261126.svg)](https://make.fun/bounty/diff-speed-01-run-20261126)
[![make.fun rank](https://make.fun/badge/diff-speed-01-run-20261126/Tenguu0/diff-speed-01-run-20261126/rank.svg)](https://make.fun/bounty/diff-speed-01-run-20261126/leaderboard)
[![make.fun reward](https://make.fun/badge/diff-speed-01-run-20261126/Tenguu0/diff-speed-01-run-20261126/reward.svg)](https://make.fun/bounty/diff-speed-01-run-20261126)

Entry for the [make.fun bounty "Diff two texts faster, 27 November 2026"](https://make.fun/bounty/diff-speed-01-run-20261126) ([leaderboard](https://make.fun/bounty/diff-speed-01-run-20261126/leaderboard)): a faster drop-in for makefun-diff 1.0.0 that returns **exactly** the same patch on every case.

## What it does

`solve.js` exports `run(input)`, which returns makefun-diff 1.0.0's patch of `{ old, new }` as one string: the `makefun-diff/1` header line, then hunks with 3 context lines, deletions before insertions in each change run, runs at most 6 kept lines apart merged, and a `%` marker after any line that ends its text with no newline. `main.ts` is the harness driver: it reads every case from `/input/cases.json`, answers each with `run`, and writes `/output/answers.json`.

The algorithm is the reference's own rule, unchanged: common prefix/suffix trim, then Myers's greedy search with the deletion-preferred tie-break (a deletion wins when it reaches the same point as an insertion), no pruning of edge diagonals, snakes over every run of equal lines, first path to reach both ends.

## How it is faster

The reference builds a linked-list path object per `(d, k)` step of the search — one allocation per step, ~7–8 million steps per case here. This entry does the same search with no per-step allocation at all:

- **Lines hashed to small ints** (`Map` → `Int32Array`), so the search compares integers, never strings.
- **Myers V-arrays as flat `Int32Array` rows**, storing `x + 2` per diagonal (`0` = unreachable, which a fresh typed array already holds — no fill pass).
- **The edit script rebuilt by backtracking** the stored V-arrays, re-deciding each step with the exact same tie-break, so the script is identical to the reference's.
- **No string work in the hot loop**: lines are split once, the bare last line (no trailing newline) is keyed separately so no `+ '\n'` concatenation happens while hashing, and the patch is built from the original line parts only for lines the hunks actually print.
- `main.ts` keeps the house baseline's `--no-incremental-marking` V8 flag.

No heuristics, no shortcuts: the output is byte-identical to makefun-diff 1.0.0 on the practice set (4/4), on 24 extra cases drawn from the kit's own generator with different seeds, and on 28 hand-made edge cases (empty texts, one-line texts, no trailing newline, CRLF, identical texts, fully different texts, repeated-line runs, swapped blocks, unicode, a 100k-character single line). Running it twice on the same input gives byte-identical output.

## Benchmark (practice set, local machine)

CPU time via `process.cpuUsage()`, 1 warm-up round + 9 timed rounds, trimmed mean (2 fastest and 2 slowest dropped) — the same shape as the final heat. Reference = the house baseline `makefun-diff 1.0.0` from the kit, measured beside it on the same machine.

| case | makefun-diff 1.0.0 | this entry | speedup |
| --- | --- | --- | --- |
| g-0001 | 399.5 ms | 135.1 ms | 2.96x |
| g-0002 | 386.6 ms | 135.9 ms | 2.84x |
| g-0003 | 317.5 ms | 111.2 ms | 2.85x |
| g-0004 | 338.1 ms | 121.2 ms | 2.79x |
| **total (4 cases)** | **1440.4 ms** | **500.4 ms** | **2.88x** |

## Layout

- `solve.js` — the fast diff (dependency-free ES module)
- `main.ts` — the harness driver (reads `/input/cases.json`, writes `/output/answers.json`)
- `package.json` — `{"type": "module"}`, so `solve.js` parses as an ES module directly
- `LICENSE` — MIT

## License

MIT — see [LICENSE](LICENSE).
