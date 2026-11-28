// Contract (makefun-diff 1.0.0, exact): run({ old, new }) returns one
// string — the `makefun-diff/1` header, then hunks with 3 context lines.
// Changes come from trimming the common prefix/suffix, then Myers greedy
// with the deletion-preferred tie-break and snakes over equal lines;
// runs at most 6 kept lines apart merge, and a line with no trailing
// newline is followed by a `%` line. Byte-identical output, every input.
//
// Fast drop-in for makefun-diff 1.0.0 (MIT, see LICENSE).
// Same patch, byte for byte, computed the same way the reference rule states
// (common prefix/suffix trim, then Myers greedy with the deletion-preferred
// tie-break, snakes over equal lines, hunks with 3 context lines, runs at
// most 6 kept lines apart merged) — but with the search done on line ids
// (small ints) in flat Int32Array V-arrays instead of per-path objects, and
// the edit script rebuilt by backtracking the stored V-arrays with the exact
// same tie-break, so the script is identical to the reference's.
//
// The reference allocates a linked-list path object per (d, k) step; here
// every step is a few integer loads/stores, and no object is allocated in
// the hot loop at all. V[d] stores x + 2 per diagonal (0 = unreachable,
// which a fresh Int32Array already holds, so no fill pass is needed).

const KEEP = 0;
const DELETE = 1;
const INSERT = 2;

/**
 * The edit script of A into B as [{ kind, count }] in order, kinds KEEP /
 * DELETE / INSERT. Exact Myers greedy per the makefun-diff rule: for
 * d = 0, 1, 2, ... and each diagonal k = x - y from -d to d in steps of 2,
 * the furthest point a path of d edits reaches on k is one old line past the
 * (d-1)-point on k - 1 (deletion) or one new line past the (d-1)-point on
 * k + 1 (insertion), whichever lies further into the old text, the deletion
 * when both reach the same point; a move past either text's end is no
 * candidate; from that point the path follows every run of equal lines.
 * The first path to reach both ends is the script.
 *
 * V[d] is an Int32Array(2d + 1) holding, per diagonal k (index k + d), the
 * post-snake old position x plus 2, or 0 when that diagonal was unreachable
 * at that d. The script is rebuilt by walking back from (D, kEnd),
 * re-deciding each step with the same rule from V[d - 1].
 */
function editRuns(A, B) {
  const n = A.length;
  const m = B.length;
  if (n === 0 && m === 0) return [];
  const n1 = n - 1;
  const m1 = m - 1;
  const maxEdit = n + m;
  const Vs = new Array(maxEdit + 1);

  // d = 0: the snake from (-1, -1) on diagonal 0.
  let V = new Int32Array(1);
  let x = -1;
  let steps = n < m ? n : m;
  while (steps-- > 0 && A[x + 1] === B[x + 1]) x++;
  V[0] = x + 2;
  Vs[0] = V;
  let D = 0;
  let kEnd = 0;
  if (x + 1 < n || x + 1 < m) {
    let found = false;
    for (let d = 1; d <= maxEdit && !found; d++) {
      V = new Int32Array(2 * d + 1);
      const prev = Vs[d - 1];
      const lastJ = 2 * d;
      // j = k + d runs 0, 2, ..., 2d; k = j - d. prev[j - 2] is the
      // deletion predecessor (diagonal k - 1), prev[j] the insertion one
      // (diagonal k + 1); prev[j - 2] of this step is prev[j] of the step
      // before, so it is carried in rm.
      let rm = 0;
      for (let j = 0; j <= lastJ; j += 2) {
        const k = j - d;
        const ad = j < lastJ ? prev[j] : 0;
        // Stored values are x + 2; 0 means unreachable.
        // canRemove: rm's x + 1 < n, i.e. rm - 1 < n (rm - 2 + 1 < n).
        // canAdd: ad's x - k < m, i.e. ad - k < m + 2.
        const canRemove = rm !== 0 && rm - 1 < n;
        const canAdd = ad !== 0 && ad - k < m + 2;
        if (canRemove || canAdd) {
          const byDel = canRemove ? rm - 1 : -2;
          const byIns = canAdd ? ad - 2 : -2;
          // Deletion-preferred tie-break, exactly as the reference.
          x = byDel >= byIns ? rm - 1 : ad - 2;
          let y = x - k;
          // The snake: usually its first pair already differs, so test
          // that pair before computing the run's limit.
          if (x < n1 && y < m1 && A[x + 1] === B[y + 1]) {
            x++;
            y++;
            let s = n1 - x;
            const s2 = m1 - y;
            if (s2 < s) s = s2;
            while (s-- > 0 && A[x + 1] === B[y + 1]) {
              x++;
              y++;
            }
          }
          V[j] = x + 2;
          if (x >= n1 && y >= m1) {
            D = d;
            kEnd = k;
            found = true;
            break;
          }
        }
        rm = ad;
      }
      Vs[d] = V;
    }
    if (!found) throw new Error('makefun-diff: the search ended without reaching both ends');
  }

  // Backtrack: rebuild the run list from the stored V-arrays.
  const rev = [];
  x = Vs[D][kEnd + D] - 2;
  let k = kEnd;
  for (let d = D; d > 0; d--) {
    const prev = Vs[d - 1];
    const lastJ = 2 * d - 2;
    const j = k + d;
    const rm = j - 2 >= 0 ? prev[j - 2] : 0;
    const ad = j <= lastJ ? prev[j] : 0;
    const canRemove = rm !== 0 && rm - 1 < n;
    const canAdd = ad !== 0 && ad - k < m + 2;
    const byDel = canRemove ? rm - 1 : -2;
    const byIns = canAdd ? ad - 2 : -2;
    const isDel = byDel >= byIns;
    const x0 = isDel ? rm - 1 : ad - 2;
    const snake = x - x0;
    if (snake > 0) rev.push({ kind: KEEP, count: snake });
    rev.push({ kind: isDel ? DELETE : INSERT, count: 1 });
    x = isDel ? rm - 2 : ad - 2;
    k = isDel ? k - 1 : k + 1;
  }
  if (x + 1 > 0) rev.push({ kind: KEEP, count: x + 1 });
  // Reverse and merge adjacent runs of the same kind.
  const runs = [];
  for (let i = rev.length - 1; i >= 0; i--) {
    const r = rev[i];
    const last = runs[runs.length - 1];
    if (last !== undefined && last.kind === r.kind) last.count += r.count;
    else runs.push({ kind: r.kind, count: r.count });
  }
  return runs;
}

/**
 * A line as the patch writes it: its op, the line's text, a newline, and "%"
 * on a line of its own when the line had none. `part` is the line without
 * its "\n"; `hasNL` says whether it had one.
 */
function written(op, part, hasNL) {
  return hasNL ? op + part + '\n' : op + part + '\n%\n';
}

/** makefun-diff 1.0.0's answer for one case's input: its patch of { old, new }, as one string. */
export function run(input) {
  // Input gate: run() takes exactly { old, new }, two strings. Anything
  // else (null, undefined, a non-object, a missing or non-string side) is
  // a caller error, not a diff — fail fast with a TypeError naming the bad
  // side, instead of failing confusingly deeper in the search. Valid inputs
  // pass through untouched, so the patch is unchanged.
  if (input === null || typeof input !== 'object') {
    throw new TypeError('makefun-diff: run() expects { old, new }, two strings');
  }
  if (typeof input.old !== 'string') {
    throw new TypeError('makefun-diff: input.old must be a string');
  }
  if (typeof input.new !== 'string') {
    throw new TypeError('makefun-diff: input.new must be a string');
  }
  // A text is cut after every "\n" (the only separator); a last line with
  // no "\n" is a line too. split("\n") gives the lines without their "\n":
  // every part but the last is a line with one, and the last part is a line
  // without one unless it is empty (then the text ended in "\n", or is empty).
  const oldParts = input.old.split('\n');
  const newParts = input.new.split('\n');
  const oldEndsNL = oldParts[oldParts.length - 1] === '';
  const newEndsNL = newParts[newParts.length - 1] === '';
  const n = oldEndsNL ? oldParts.length - 1 : oldParts.length;
  const m = newEndsNL ? newParts.length - 1 : newParts.length;

  // Hash lines to small ints (one shared map, so equal lines share an id);
  // the search then compares ints, never strings. Lines with a "\n" and
  // lines without one are different lines, so the one bare line each text
  // can have (its last) is keyed in a second map.
  const ids = new Map();
  const bareIds = new Map();
  const A = new Int32Array(n);
  const B = new Int32Array(m);
  let nextId = 0;
  for (let i = 0; i < n; i++) {
    const s = oldParts[i];
    if (!oldEndsNL && i === n - 1) {
      let id = bareIds.get(s);
      if (id === undefined) {
        id = nextId++;
        bareIds.set(s, id);
      }
      A[i] = id;
    } else {
      let id = ids.get(s);
      if (id === undefined) {
        id = nextId++;
        ids.set(s, id);
      }
      A[i] = id;
    }
  }
  for (let j = 0; j < m; j++) {
    const s = newParts[j];
    if (!newEndsNL && j === m - 1) {
      let id = bareIds.get(s);
      if (id === undefined) {
        id = nextId++;
        bareIds.set(s, id);
      }
      B[j] = id;
    } else {
      let id = ids.get(s);
      if (id === undefined) {
        id = nextId++;
        ids.set(s, id);
      }
      B[j] = id;
    }
  }

  // The common prefix, then the common suffix of what is left.
  let prefix = 0;
  while (prefix < n && prefix < m && A[prefix] === B[prefix]) prefix++;
  let suffix = 0;
  while (suffix < n - prefix && suffix < m - prefix && A[n - 1 - suffix] === B[m - 1 - suffix]) suffix++;

  const runs = [];
  if (prefix > 0) runs.push({ kind: KEEP, count: prefix });
  runs.push(...editRuns(A.subarray(prefix, n - suffix), B.subarray(prefix, m - suffix)));
  if (suffix > 0) runs.push({ kind: KEEP, count: suffix });

  // The change runs: each a stretch of deletions and insertions between two kept lines, at old line o and new line p.
  const changes = [];
  let o = 0;
  let p = 0;
  let deleted = 0;
  let inserted = 0;
  for (const r of runs) {
    if (r.kind === KEEP) {
      o += r.count;
      p += r.count;
      continue;
    }
    let c = changes[changes.length - 1];
    if (c === undefined || c.o + c.dels !== o || c.p + c.ins !== p) {
      c = { o, p, dels: 0, ins: 0 };
      changes.push(c);
    }
    if (r.kind === DELETE) {
      c.dels += r.count;
      o += r.count;
      deleted += r.count;
    } else {
      c.ins += r.count;
      p += r.count;
      inserted += r.count;
    }
  }

  // The hunks: change runs at most 2 * 3 kept lines apart share one.
  const hunks = [];
  for (const c of changes) {
    const h = hunks[hunks.length - 1];
    const prev = h !== undefined ? h[h.length - 1] : undefined;
    if (prev !== undefined && c.o - (prev.o + prev.dels) <= 2 * 3) h.push(c);
    else hunks.push([c]);
  }
  const out = [`makefun-diff/1 old=${n} new=${m} hunks=${hunks.length} deleted=${deleted} inserted=${inserted}\n`];
  for (const h of hunks) {
    const first = h[0];
    const last = h[h.length - 1];
    const oldStart = Math.max(0, first.o - 3);
    const newStart = first.p - (first.o - oldStart);
    const after = Math.min(3, n - (last.o + last.dels));
    const oldEnd = last.o + last.dels + after;
    const newEnd = last.p + last.ins + after;
    out.push(`@ ${oldStart + 1} ${oldEnd - oldStart} ${newStart + 1} ${newEnd - newStart}\n`);
    let at = oldStart;
    for (const c of h) {
      for (; at < c.o; at++) out.push(written('=', oldParts[at], oldEndsNL || at < n - 1));
      for (let i = 0; i < c.dels; i++) out.push(written('-', oldParts[c.o + i], oldEndsNL || c.o + i < n - 1));
      for (let i = 0; i < c.ins; i++) out.push(written('+', newParts[c.p + i], newEndsNL || c.p + i < m - 1));
      at = c.o + c.dels;
    }
    for (; at < oldEnd; at++) out.push(written('=', oldParts[at], oldEndsNL || at < n - 1));
  }
  return out.join('');
}
