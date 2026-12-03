// Nonogram solver for make.fun nonogram-solver-01-run-20261202.
//
// Strategy (all deterministic, budgeted by work -- never by the wall clock,
// so two executions always write the same bytes):
//   1. Exact line solving to a fixed point: for every row and column, a
//      forward/backward dynamic program over the clue's blocks finds the
//      cells every consistent placement agrees on.
//   2. Probing: every unknown cell is tried both ways with line solving;
//      a value that contradicts is ruled out, and cells both trials agree
//      on are set. Repeated to a fixed point.
//   3. Depth-first search: branch on the first unknown cell of the
//      shortest (fewest-unknown) line, filled first, with probing at
//      every node. The search stops at a fixed work budget (counted in
//      line solves), so its result never depends on timing.
//   4. If the budget runs out, the best partial grid found is written
//      with unknown cells as '.', which is still a valid answer format
//      (worth 0 points, but the instance counts as answered).
//
// Only Node's built-in modules are used; nothing is read from the network,
// the clock, or the environment except the input/output directories
// (MAKEFUN_INPUT_DIR / MAKEFUN_OUTPUT_DIR, defaulting to /input /output
// as the grader provides them).
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const UNKNOWN = 0;
const FILLED = 1;
const EMPTY = 2;

// ---------------------------------------------------------------------------
// Line solving
//
// A line is an array of UNKNOWN / FILLED / EMPTY cells, a clue is the list
// of block lengths. solveLine writes into `out` every cell all consistent
// placements agree on (FILLED, EMPTY, or UNKNOWN when placements disagree)
// and returns false when no placement fits the line at all.
//
// The forward table fwd[j][i] says whether blocks 0..j-1 fit in cells
// [0, i); the backward table bwd[j][i] whether blocks j..k-1 fit in cells
// [i, L). A cell can be empty when some split of the blocks around it
// fits both sides; a block can cover a cell when the blocks before and
// after it fit around that placement. Scratch arrays are passed in and
// reused across calls so the solver allocates almost nothing per line.
// ---------------------------------------------------------------------------
function solveLine(line, clue, out, scratch) {
  const L = line.length;
  const k = clue.length;
  const W1 = L + 1;
  const W2 = L + 2;
  const fwd = scratch.fwd;
  const bwd = scratch.bwd;
  const emptyBefore = scratch.emptyBefore;
  const filledBefore = scratch.filledBefore;
  const canEmpty = scratch.canEmpty;
  const fillMark = scratch.fillMark;

  emptyBefore[0] = 0;
  filledBefore[0] = 0;
  for (let i = 0; i < L; i++) {
    emptyBefore[i + 1] = emptyBefore[i] + (line[i] === EMPTY ? 1 : 0);
    filledBefore[i + 1] = filledBefore[i] + (line[i] === FILLED ? 1 : 0);
  }
  const noEmpty = (a, b) => emptyBefore[b] - emptyBefore[a] === 0;
  const noFilled = (a, b) => filledBefore[b] - filledBefore[a] === 0;

  for (let i = 0; i <= L; i++) fwd[i] = noFilled(0, i) ? 1 : 0;
  // Entries the recurrences never write must be zero, not stale from a
  // previous call reusing this scratch: j blocks cannot fit in 0 cells.
  for (let j = 1; j <= k; j++) fwd[j * W1] = 0;
  for (let j = 1; j <= k; j++) {
    const len = clue[j - 1];
    const base = j * W1;
    const prev = (j - 1) * W1;
    for (let i = 1; i <= L; i++) {
      let ok = fwd[base + i - 1] === 1 && line[i - 1] !== FILLED;
      const s = i - len;
      if (!ok && s >= 0 && noEmpty(s, i)) {
        if (j === 1) ok = fwd[s] === 1;
        else ok = s >= 1 && line[s - 1] !== FILLED && fwd[prev + s - 1] === 1;
      }
      fwd[base + i] = ok ? 1 : 0;
    }
  }
  if (fwd[k * W1 + L] !== 1) return false;

  for (let i = 0; i <= L; i++) bwd[k * W2 + i] = noFilled(i, L) ? 1 : 0;
  // Likewise: blocks j..k-1 cannot fit in the empty suffix [L, L) unless
  // j == k, so these entries are zero, not stale.
  for (let j = 0; j < k; j++) bwd[j * W2 + L] = 0;
  for (let j = k - 1; j >= 0; j--) {
    const len = clue[j];
    const base = j * W2;
    const next = (j + 1) * W2;
    for (let i = L - 1; i >= 0; i--) {
      let ok = line[i] !== FILLED && bwd[base + i + 1] === 1;
      const e = i + len;
      if (!ok && e <= L && noEmpty(i, e)) {
        if (j === k - 1) ok = bwd[k * W2 + e] === 1;
        else ok = e < L && line[e] !== FILLED && bwd[next + e + 1] === 1;
      }
      bwd[base + i] = ok ? 1 : 0;
    }
  }

  canEmpty.fill(0, 0, L);
  for (let c = 0; c < L; c++) {
    if (line[c] === FILLED) continue;
    for (let j = 0; j <= k; j++) {
      if (fwd[j * W1 + c] === 1 && bwd[j * W2 + c + 1] === 1) {
        canEmpty[c] = 1;
        break;
      }
    }
  }
  fillMark.fill(0, 0, L + 1);
  for (let j = 0; j < k; j++) {
    const len = clue[j];
    for (let s = 0; s + len <= L; s++) {
      if (!noEmpty(s, s + len)) continue;
      const left = j === 0 ? fwd[s] === 1 : s >= 1 && line[s - 1] !== FILLED && fwd[j * W1 + s - 1] === 1;
      if (!left) continue;
      const e = s + len;
      const right = j === k - 1 ? bwd[k * W2 + e] === 1 : e < L && line[e] !== FILLED && bwd[(j + 1) * W2 + e + 1] === 1;
      if (!right) continue;
      fillMark[s]++;
      fillMark[e]--;
    }
  }
  let run = 0;
  for (let c = 0; c < L; c++) {
    run += fillMark[c];
    const f = run > 0;
    const e = canEmpty[c] === 1;
    if (!f && !e) return false;
    out[c] = f && e ? UNKNOWN : f ? FILLED : EMPTY;
  }
  return true;
}

// Scratch buffers for one line solve; sized for the longest line and the
// most blocks of the puzzle being solved. NOTE: the line buffers MUST have
// exactly the line's length (width for rows, height for columns), because
// solveLine takes the line length from `line.length`; a longer reused
// buffer would silently append stale cells to the line.
function makeScratch(width, height, maxBlocks) {
  const maxLen = Math.max(width, height);
  return {
    fwd: new Uint8Array((maxBlocks + 1) * (maxLen + 1)),
    bwd: new Uint8Array((maxBlocks + 1) * (maxLen + 2)),
    emptyBefore: new Int32Array(maxLen + 1),
    filledBefore: new Int32Array(maxLen + 1),
    canEmpty: new Uint8Array(maxLen),
    fillMark: new Int32Array(maxLen + 1),
    rowBuf: new Int8Array(width),
    rowOut: new Int8Array(width),
    colBuf: new Int8Array(height),
    colOut: new Int8Array(height),
  };
}

// ---------------------------------------------------------------------------
// Whole-grid propagation
// ---------------------------------------------------------------------------
function lineClue(cells) {
  const out = [];
  let run = 0;
  for (let i = 0; i < cells.length; i++) {
    if (cells[i] === FILLED) run++;
    else if (run > 0) {
      out.push(run);
      run = 0;
    }
  }
  if (run > 0) out.push(run);
  return out;
}

function verify(puzzle, grid) {
  const { width: W, height: H, rows, cols } = puzzle;
  const same = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]);
  for (let y = 0; y < H; y++) {
    if (!same(lineClue(grid.subarray(y * W, (y + 1) * W)), rows[y])) return false;
  }
  for (let x = 0; x < W; x++) {
    const col = new Int8Array(H);
    for (let y = 0; y < H; y++) col[y] = grid[y * W + x];
    if (!same(lineClue(col), cols[x])) return false;
  }
  return true;
}

// Line solving to a fixed point on `grid` (changed in place). Only lines
// flagged dirty are (re)solved. Returns { status, work } where work counts
// the line solves spent; it stops with status 'stuck' at `budget`.
function lineSolve(puzzle, grid, budget, scratch, dirtyRows, dirtyCols) {
  const { width: W, height: H, rows, cols } = puzzle;
  const rowDirty = dirtyRows ?? new Uint8Array(H).fill(1);
  const colDirty = dirtyCols ?? new Uint8Array(W).fill(1);
  const rowBuf = scratch.rowBuf;
  const rowOut = scratch.rowOut;
  const colBuf = scratch.colBuf;
  const colOut = scratch.colOut;
  let work = 0;
  for (let more = true; more; ) {
    more = false;
    for (let y = 0; y < H; y++) {
      if (!rowDirty[y]) continue;
      rowDirty[y] = 0;
      let unknown = 0;
      for (let x = 0; x < W; x++) {
        rowBuf[x] = grid[y * W + x];
        if (rowBuf[x] === UNKNOWN) unknown++;
      }
      if (unknown === 0) continue;
      if (++work > budget) return { status: 'stuck', work };
      if (!solveLine(rowBuf, rows[y], rowOut, scratch)) return { status: 'contradiction', work };
      for (let x = 0; x < W; x++) {
        if (rowOut[x] !== rowBuf[x]) {
          grid[y * W + x] = rowOut[x];
          colDirty[x] = 1;
          more = true;
        }
      }
    }
    for (let x = 0; x < W; x++) {
      if (!colDirty[x]) continue;
      colDirty[x] = 0;
      let unknown = 0;
      for (let y = 0; y < H; y++) {
        colBuf[y] = grid[y * W + x];
        if (colBuf[y] === UNKNOWN) unknown++;
      }
      if (unknown === 0) continue;
      if (++work > budget) return { status: 'stuck', work };
      if (!solveLine(colBuf, cols[x], colOut, scratch)) return { status: 'contradiction', work };
      for (let y = 0; y < H; y++) {
        if (colOut[y] !== colBuf[y]) {
          grid[y * W + x] = colOut[y];
          rowDirty[y] = 1;
          more = true;
        }
      }
    }
  }
  for (let i = 0; i < grid.length; i++) {
    if (grid[i] === UNKNOWN) return { status: 'stuck', work };
  }
  return { status: verify(puzzle, grid) ? 'solved' : 'contradiction', work };
}

// One cell set, on a copy: the copy and its status.
function trial(puzzle, grid, cell, value, budget, scratch) {
  const g = grid.slice();
  g[cell] = value;
  const { width: W, height: H } = puzzle;
  const dr = new Uint8Array(H);
  const dc = new Uint8Array(W);
  dr[(cell / W) | 0] = 1;
  dc[cell % W] = 1;
  const r = lineSolve(puzzle, g, budget, scratch, dr, dc);
  return { grid: g, status: r.status, work: r.work };
}

// Probing on `grid` (changed in place): line solving, then each unknown
// cell tried filled and empty; a value that contradicts is ruled out (the
// other is set), the cells both trials agree on are set, until a full pass
// moves nothing.
function probe(puzzle, grid, budget, scratch) {
  let work = 0;
  let r = lineSolve(puzzle, grid, budget, scratch);
  work += r.work;
  if (r.status !== 'stuck' || work > budget) return { status: r.status, work };
  for (let moved = true; moved; ) {
    moved = false;
    for (let cell = 0; cell < grid.length; cell++) {
      if (grid[cell] !== UNKNOWN) continue;
      const a = trial(puzzle, grid, cell, FILLED, budget - work, scratch);
      work += a.work;
      if (a.status === 'solved') {
        grid.set(a.grid);
        return { status: 'solved', work };
      }
      const b = trial(puzzle, grid, cell, EMPTY, budget - work, scratch);
      work += b.work;
      if (work > budget) return { status: 'stuck', work };
      if (b.status === 'solved' && a.status === 'contradiction') {
        grid.set(b.grid);
        return { status: 'solved', work };
      }
      if (a.status === 'contradiction' && b.status === 'contradiction') {
        return { status: 'contradiction', work };
      }
      let changed = false;
      if (a.status === 'contradiction') {
        grid.set(b.grid);
        changed = true;
      } else if (b.status === 'contradiction') {
        grid.set(a.grid);
        changed = true;
      } else {
        for (let i = 0; i < grid.length; i++) {
          if (grid[i] === UNKNOWN && a.grid[i] !== UNKNOWN && a.grid[i] === b.grid[i]) {
            grid[i] = a.grid[i];
            changed = true;
          }
        }
        if (changed) {
          r = lineSolve(puzzle, grid, budget - work, scratch);
          work += r.work;
          if (r.status !== 'stuck') return { status: r.status, work };
        }
      }
      if (changed) moved = true;
    }
  }
  return { status: 'stuck', work };
}

// The unknown cell to branch on: the first unknown cell of the line with
// the fewest unknown cells (rows first, then columns).
function branchCell(puzzle, grid) {
  const { width: W, height: H } = puzzle;
  let best = -1;
  let bestCount = Infinity;
  for (let y = 0; y < H; y++) {
    let n = 0;
    let first = -1;
    for (let x = 0; x < W; x++) {
      if (grid[y * W + x] === UNKNOWN) {
        n++;
        if (first < 0) first = y * W + x;
      }
    }
    if (n > 0 && n < bestCount) {
      bestCount = n;
      best = first;
    }
  }
  for (let x = 0; x < W; x++) {
    let n = 0;
    let first = -1;
    for (let y = 0; y < H; y++) {
      if (grid[y * W + x] === UNKNOWN) {
        n++;
        if (first < 0) first = y * W + x;
      }
    }
    if (n > 0 && n < bestCount) {
      bestCount = n;
      best = first;
    }
  }
  return best;
}

// Depth-first search for one solution, within `budget` line solves.
// Returns { solution, work, complete }: complete when the whole tree was
// searched within the budget (or a solution was found).
function search(puzzle, budget, scratch) {
  let solution = null;
  let work = 0;
  let out = false;
  const settle = (grid) => {
    const r = probe(puzzle, grid, budget - work, scratch);
    work += r.work;
    if (work > budget) out = true;
    return r.status;
  };
  const visit = (grid) => {
    if (out || solution) return;
    const status = settle(grid);
    if (out || status === 'contradiction') return;
    if (status === 'solved') {
      solution = grid;
      return;
    }
    const cell = branchCell(puzzle, grid);
    for (const v of [FILLED, EMPTY]) {
      const g = grid.slice();
      g[cell] = v;
      visit(g);
      if (out || solution) return;
    }
  };
  visit(new Int8Array(puzzle.width * puzzle.height));
  return { solution, work, complete: !out };
}

// Work budget for one puzzle, by size: the small and medium puzzles are
// where this solver wins its points, so they get the deep budgets; the
// 60-70 puzzles get a bounded best effort so they cannot eat the wall
// the other puzzles need.
function budgetFor(puzzle) {
  const cells = puzzle.width * puzzle.height;
  if (cells <= 900) return 60000;
  if (cells <= 2600) return 300000;
  return 40000;
}

function solvePuzzle(puzzle) {
  let maxBlocks = 0;
  for (const c of puzzle.rows) maxBlocks = Math.max(maxBlocks, c.length);
  for (const c of puzzle.cols) maxBlocks = Math.max(maxBlocks, c.length);
  const scratch = makeScratch(puzzle.width, puzzle.height, maxBlocks);
  const budget = budgetFor(puzzle);
  const { solution } = search(puzzle, budget, scratch);
  if (solution) return solution;
  // Best effort fallback: the propagated partial grid, unknowns as empty.
  // Still a valid answer format, worth 0 points but counts as answered.
  const grid = new Int8Array(puzzle.width * puzzle.height);
  lineSolve(puzzle, grid, budget, scratch);
  return grid;
}

// ---------------------------------------------------------------------------
// Input / output
// ---------------------------------------------------------------------------
function readPuzzle(text) {
  const lines = text.trim().split('\n');
  const [width, height] = lines[0].split(' ').map(Number);
  const clue = (l) => (l.trim() === '0' ? [] : l.trim().split(' ').map(Number));
  return {
    width,
    height,
    rows: lines.slice(1, 1 + height).map(clue),
    cols: lines.slice(1 + height, 1 + height + width).map(clue),
  };
}

function gridText(puzzle, grid) {
  const { width: W, height: H } = puzzle;
  const lines = [];
  for (let y = 0; y < H; y++) {
    let row = '';
    for (let x = 0; x < W; x++) row += grid[y * W + x] === FILLED ? '#' : '.';
    lines.push(row);
  }
  return lines.join('\n') + '\n';
}

const I = process.env.MAKEFUN_INPUT_DIR ?? '/input';
const O = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';
for (const id of readdirSync(I).sort()) {
  const puzzle = readPuzzle(readFileSync(join(I, id, 'puzzle.txt'), 'utf8'));
  const grid = solvePuzzle(puzzle);
  mkdirSync(join(O, id), { recursive: true });
  writeFileSync(join(O, id, 'solution.txt'), gridText(puzzle, grid));
}
