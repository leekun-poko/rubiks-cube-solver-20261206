// Rubik's Cube solver entry: reads every cube of the set from the input
// folder, solves each one as shortly as it can, and writes the answers
// to the output folder, one solution.txt per instance.
//
// The work runs in two phases, and the order matters:
//
//   Phase A - the safety net. Every cube is solved once with a plain
//   two-phase solve (see twophase.mjs), and its answer is written to
//   the output folder right away. From this moment on, every cube has
//   an answer on disk, whatever happens later: if anything goes wrong
//   during the improving phase, or the run is cut short, the answers
//   that stand are these. Reading, solving and writing are guarded
//   cube by cube, so a cube that fails at any of those steps does not
//   affect the others; the shared start-up (reading the input folder
//   and generating the search tables) sits outside those guards.
//
//   Phase B - improving. Each cube is revisited and its answer is
//   shortened as far as the budgets allow:
//     1. The continuing two-phase search works on the plain view with
//        a much larger budget, keeping the shortest answer it finds.
//     2. The cube is looked at from all 24 whole-cube rotations, and
//        its inverse is looked at from all 24 rotations too. Each view
//        is the same cube in disguise, but the search walks a different
//        path through it, so some views give shorter answers than
//        others. Answers found in a rotated view are translated back
//        into the original orientation, and answers found for the
//        inverse are inverted, before they are kept.
//   Every candidate is checked by actually applying it to the cube;
//   only a candidate that solves the cube and is shorter than the best
//   so far is kept, and the moment one is kept, the cube's answer file
//   is rewritten with it.
//
// Budgets are counted in search nodes, never in seconds, and the order
// of views is fixed, so two runs of this program on the same set write
// exactly the same bytes. One global node budget counts every node the
// program spends, the safety net included, and bounds the improving
// phase: when it runs out, improving stops and the phase A answers
// stand. The budgets were sized on the practice set so the whole run
// finishes well inside the set's 60 second limit, and the safety net
// answers are on disk within the first seconds regardless.

import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import {
  Cube, MOVE_NAMES, ROTATION_ORDER, rotateFacelets, unrotateMoves, invertSolution,
} from "./cube.mjs";
import { initTables, solveBest } from "./twophase.mjs";

const INPUT_DIR = process.env.MAKEFUN_INPUT_DIR ?? "/input";
const OUTPUT_DIR = process.env.MAKEFUN_OUTPUT_DIR ?? "/output";

// Node budgets. A "node" is one step of the depth-first search.
const FIRST_SOLVE_BUDGET = 50_000_000; // per cube, the safety net: generous, stops at its first answer
const IDENTITY_BUDGET = 30_000_000; // the continuing search on the plain view
const VIEW_BUDGET = 700_000; // per rotated or inverse view
const GLOBAL_BUDGET = 680_000_000; // counts every node spent, safety net included; bounds phase B
// A cube never needs an answer shorter than 14 to score full points:
// the scrambles are 16-18 moves and par is the scramble length minus 2,
// so par is at least 14, and an answer of at most par already scores
// the maximum. Digging stops there.
const ENOUGH = 14;

let globalNodes = 0;

function runSearch(view: Cube, maxLength: number, limit: number, firstOnly = false): number[] | null {
  const budget = { nodes: 0, limit };
  const found = solveBest(view, maxLength, budget, firstOnly);
  globalNodes += budget.nodes;
  return found;
}

type Entry = { id: string; facelets: string; cube: Cube | null; best: number[] | null };

function writeAnswer(entry: Entry): void {
  mkdirSync(join(OUTPUT_DIR, entry.id), { recursive: true });
  const text = entry.best ? entry.best.map((m) => MOVE_NAMES[m]).join(" ") + "\n" : "";
  writeFileSync(join(OUTPUT_DIR, entry.id, "solution.txt"), text);
}

// Phase A for one cube: the plain first solve. Throws on failure; the
// caller contains the failure to this cube.
function safetyNet(entry: Entry): void {
  const cube = Cube.fromFacelets(entry.facelets);
  if (cube === null) throw new Error("cube.txt names no cube");
  entry.cube = cube;
  if (cube.isSolved()) { entry.best = []; return; }
  const found = runSearch(cube, 22, FIRST_SOLVE_BUDGET, true);
  if (!found) throw new Error("no first solution found");
  entry.best = found;
}

// Phase B for one cube: shorten the safety-net answer as far as the
// budgets allow, rewriting the answer file after every improvement.
function improve(entry: Entry): void {
  const cube = entry.cube;
  if (cube === null || entry.best === null || entry.best.length <= ENOUGH) return;
  const consider = (candidate: number[] | null) => {
    if (!candidate) return;
    if (entry.best && candidate.length >= entry.best.length) return;
    if (cube.clone().apply(candidate).isSolved()) {
      entry.best = candidate;
      writeAnswer(entry);
    }
  };
  const budgetLeft = () => globalNodes < GLOBAL_BUDGET;
  try {
    // Step 1: the continuing search on the plain view.
    if (budgetLeft()) consider(runSearch(cube, 22, IDENTITY_BUDGET));

    // Step 2: the other views. Rotations of the cube first, then
    // rotations of its inverse; an answer for the inverse is inverted
    // back into an answer for the cube itself.
    if (entry.best.length > ENOUGH && budgetLeft()) {
      const inverseText = cube.inverse().toFacelets();
      const views: { text: string; rot: (typeof ROTATION_ORDER)[number]; inverse: boolean }[] = [];
      for (const rot of ROTATION_ORDER.slice(1)) views.push({ text: rotateFacelets(entry.facelets, rot), rot, inverse: false });
      for (const rot of ROTATION_ORDER) views.push({ text: rotateFacelets(inverseText, rot), rot, inverse: true });
      for (const view of views) {
        if (entry.best.length <= ENOUGH) break;
        if (!budgetLeft()) break;
        const viewCube = Cube.fromFacelets(view.text);
        if (viewCube === null) continue;
        const found = runSearch(viewCube, entry.best.length - 1, VIEW_BUDGET);
        if (!found) continue;
        const translated = unrotateMoves(found, view.rot);
        consider(view.inverse ? invertSolution(translated) : translated);
      }
    }
  } catch (err) {
    // The best answer so far is already on disk; losing the rest of
    // this cube's improving work must not affect the other cubes.
    console.error(`improving failed for ${entry.id}: ${err instanceof Error ? err.message : err}`);
  }
}

initTables();
// Phase A, one cube at a time: read its input, solve it with the
// safety net, write its answer. Each step is guarded per cube, so a
// cube whose input cannot be read, whose facelets name no cube, or
// whose solve or write fails keeps an empty answer (or none) and
// never affects the other cubes.
const entries: Entry[] = [];
for (const id of readdirSync(INPUT_DIR).sort()) {
  const entry: Entry = { id, facelets: "", cube: null, best: null };
  entries.push(entry);
  try {
    entry.facelets = readFileSync(join(INPUT_DIR, id, "cube.txt"), "utf8").trim();
    safetyNet(entry);
  } catch (err) {
    console.error(`safety net failed for ${id}: ${err instanceof Error ? err.message : err}`);
    entry.best = null;
  }
  try {
    writeAnswer(entry);
  } catch (err) {
    console.error(`writing the answer failed for ${id}: ${err instanceof Error ? err.message : err}`);
  }
}
// Phase B: improve each cube in turn.
for (const entry of entries) improve(entry);
