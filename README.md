[![make.fun](https://make.fun/badge/nonogram-solver-01-run-20261202.svg)](https://make.fun/c/nonogram-solver-01-run-20261202)

[![rank](https://make.fun/badge/nonogram-solver-01-run-20261202/jaganrompa699-design/nonogram-solver-01-run-20261202/rank.svg)](https://make.fun/c/nonogram-solver-01-run-20261202)

[![reward](https://make.fun/badge/nonogram-solver-01-run-20261202/jaganrompa699-design/nonogram-solver-01-run-20261202/reward.svg)](https://make.fun/c/nonogram-solver-01-run-20261202)

# Nonogram solver — make.fun nonogram-solver-01-run-20261202

A single-file, standard-library-only Node 22 program (`main.ts`) that
answers all 10 instances of a set in one run: it reads
`/input/<id>/puzzle.txt` and writes `/output/<id>/solution.txt`.

## Algorithm

1. **Exact line solving** — a forward/backward dynamic program over each
   row's and column's clue finds the cells every consistent placement
   agrees on; repeated to a fixed point with dirty-line tracking.
2. **Probing** — every unknown cell is tried both ways with line solving;
   a value that contradicts is ruled out, and cells both trials agree on
   are set. Repeated to a fixed point.
3. **Depth-first search** — branches on the first unknown cell of the
   shortest line (filled first), with probing at every node.
4. **Work budget, never the clock** — the search stops at a fixed number
   of line solves (60.000 for puzzles up to 900 cells, 300.000 up to
   2.600 cells, 40.000 beyond that), so two executions write identical
   bytes. If the budget runs out, the propagated partial grid is written
   with unknown cells as `.` (valid format, 0 points, still answered).

## Local run (practice set)

```
mkdir -p out
MAKEFUN_INPUT_DIR=../nonogram-solver-01-run-20261202-kit/nonogram-solver-01-run-20261202-kit/practice/input \
MAKEFUN_OUTPUT_DIR=out node main.ts
```

## Practice result

Solves i001–i006 (6/10 instances, 600.000 points); the four 60–70
puzzles are answered in format but unsolved — random planted grids at
~50% density leave line solving with almost nothing settled, and the
search budget is spent before a solution is found. The house baseline
(line-guess 1.0.0) scores 200.000 on the same set.
