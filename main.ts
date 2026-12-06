// Rubik's Cube solver entry: reads every cube of the set from the input
// folder, solves each one as shortly as it can, and writes the answers
// to the output folder, one solution.txt per instance.
//
// How a cube is solved here:
//   1. A plain two-phase solve (see twophase.mjs) gives a first answer
//      and a length to beat. That answer is kept as a safety net:
//      whatever happens later, the cube is never left unsolved.
//   2. The continuing two-phase search then works on the same view with
//      a much larger budget, keeping the shortest answer it finds.
//   3. The cube is looked at from all 24 whole-cube rotations, and its
//      inverse is looked at from all 24 rotations too. Each view is the
//      same cube in disguise, but the search walks a different path
//      through it, so some views give shorter answers than others.
//      Answers found in a rotated view are translated back into the
//      original orientation, and answers found for the inverse are
//      inverted, before they are kept. Every candidate is checked by
//      actually applying it to the cube; only a candidate that solves
//      the cube and is shorter than the best so far is kept.
//
// Everything is budgeted in search nodes, never in seconds, and the
// order of views is fixed, so two runs of this program on the same set
// write exactly the same bytes. A single global node budget bounds the
// whole set's work; when it runs low, the later cubes keep their safety
// net and their own continuing search, and only the extra views are
// skipped. The budgets were sized on the practice set with a wide
// margin under the set's 60 second limit.

import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import {
  Cube, MOVE_NAMES, ROTATION_ORDER, rotateFacelets, unrotateMoves, invertSolution,
} from "./cube.mjs";
import { initTables, solveBest } from "./twophase.mjs";

const INPUT_DIR = process.env.MAKEFUN_INPUT_DIR ?? "/input";
const OUTPUT_DIR = process.env.MAKEFUN_OUTPUT_DIR ?? "/output";

// Node budgets. A "node" is one step of the depth-first search.
const FIRST_SOLVE_BUDGET = 50_000_000; // the safety net: generous, stops at its first answer
const IDENTITY_BUDGET = 30_000_000; // the continuing search on the plain view
const VIEW_BUDGET = 700_000; // per rotated or inverse view
const GLOBAL_BUDGET = 680_000_000; // hard bound for the whole set
// A cube never needs an answer shorter than 14 to score full points:
// the scrambles are 16-18 moves and par is the scramble length minus 2,
// so par is at least 14, and an answer of at most par already scores
// the maximum. Digging stops there.
const ENOUGH = 14;

let globalNodes = 0;

function solveOneCube(facelets: string): number[] {
  const cube = Cube.fromFacelets(facelets);
  if (cube === null) throw new Error("cube.txt names no cube");
  if (cube.isSolved()) return [];

  let best: number[] | null = null;
  const consider = (candidate: number[] | null) => {
    if (!candidate) return;
    if (best && candidate.length >= best.length) return;
    if (cube.clone().apply(candidate).isSolved()) best = candidate;
  };
  const run = (view: Cube, maxLength: number, limit: number, firstOnly = false) => {
    const budget = { nodes: 0, limit };
    const found = solveBest(view, maxLength, budget, firstOnly);
    globalNodes += budget.nodes;
    return found;
  };

  // Step 1: the safety net.
  consider(run(cube, 22, FIRST_SOLVE_BUDGET, true));
  if (!best) throw new Error("no first solution found");

  // Step 2: the continuing search on the plain view.
  if (best.length > ENOUGH) consider(run(cube, 22, IDENTITY_BUDGET));

  // Step 3: the other views. Rotations of the cube first, then
  // rotations of its inverse; an answer for the inverse is inverted
  // back into an answer for the cube itself.
  if (best.length > ENOUGH) {
    const inverseText = cube.inverse().toFacelets();
    const views: { text: string; rot: (typeof ROTATION_ORDER)[number]; inverse: boolean }[] = [];
    for (const rot of ROTATION_ORDER.slice(1)) views.push({ text: rotateFacelets(facelets, rot), rot, inverse: false });
    for (const rot of ROTATION_ORDER) views.push({ text: rotateFacelets(inverseText, rot), rot, inverse: true });
    for (const view of views) {
      if (best.length <= ENOUGH) break;
      if (globalNodes > GLOBAL_BUDGET) break;
      const viewCube = Cube.fromFacelets(view.text);
      if (viewCube === null) continue;
      const found = run(viewCube, best.length - 1, VIEW_BUDGET);
      if (!found) continue;
      const translated = unrotateMoves(found, view.rot);
      consider(view.inverse ? invertSolution(translated) : translated);
    }
  }
  return best;
}

initTables();
for (const id of readdirSync(INPUT_DIR).sort()) {
  const facelets = readFileSync(join(INPUT_DIR, id, "cube.txt"), "utf8").trim();
  const moves = solveOneCube(facelets);
  mkdirSync(join(OUTPUT_DIR, id), { recursive: true });
  writeFileSync(join(OUTPUT_DIR, id, "solution.txt"), moves.map((m) => MOVE_NAMES[m]).join(" ") + "\n");
}
