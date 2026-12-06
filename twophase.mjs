// Two-phase search, with a continuing driver.
//
// The method, in short. Phase 1 only has to reach the "halfway" family:
// every corner untwisted, every edge unflipped, and the four middle-layer
// edges back in the middle layer. From any halfway position, phase 2
// finishes the cube using only the turns that keep the family intact
// (U, D, and the half turns of R, L, F, B). Both phases are depth-first
// searches guided by pruning tables that hold exact distances for pairs
// of small coordinates.
//
// Coordinates are small numbers that capture one aspect of a position,
// small enough to tabulate how every move changes them:
//   twist (2187)   the corner twists, in base 3
//   flip (2048)    the edge flips, in base 2
//   FRtoBR (11880) where the four middle-layer edges are, and their order
//   URFtoDLF (20160)  where six of the corners are, and their order
//   URtoUL, UBtoDF (1320 each)  two halves of the up/down edge picture
//   URtoDF (20160) the two halves merged (only meaningful at halfway
//                  positions, which is exactly where phase 2 runs)
//   parity (2)     whether the corner permutation is even or odd
// The "where and order" coordinates are partial-permutation ranks: the
// combination of slots the tracked pieces occupy, times the factorial
// rank of the order they appear in. They are defined for every position,
// which is what lets the search carry phase-2 coordinates through
// phase 1 by simply replaying the phase-1 moves on them at the leaf.
//
// The driver differs from a plain two-phase solve in one way that
// matters: it does not stop at the first solution. It walks phase-1
// depths in increasing order, and for every halfway position it tries
// phase 2 in the room left under the best total length found so far.
// Every solution found shrinks that room, so the search keeps improving
// its answer until its node budget is spent. The budget is counted in
// search nodes, never in seconds, so the answer is the same on every run.

import { Cube } from "./cube.mjs";

// ---- Small combinatorics ---------------------------------------------------

const FACT = [1, 1, 2, 6, 24, 120, 720, 5040, 40320];
function binom(n, k) {
  if (k < 0 || k > n) return 0;
  if (k > n - k) k = n - k;
  let r = 1;
  for (let i = 0; i < k; i++) r = (r * (n - i)) / (i + 1);
  return r;
}

// ---- Coordinates -------------------------------------------------------------

function twistOf(cube) {
  let v = 0;
  for (let i = 0; i < 7; i++) v = 3 * v + cube.co[i];
  return v;
}
function withTwist(cube, v) {
  let sum = 0;
  for (let i = 6; i >= 0; i--) {
    cube.co[i] = v % 3;
    sum += cube.co[i];
    v = (v / 3) | 0;
  }
  cube.co[7] = (3 - (sum % 3)) % 3;
}
function flipOf(cube) {
  let v = 0;
  for (let i = 0; i < 11; i++) v = 2 * v + cube.eo[i];
  return v;
}
function withFlip(cube, v) {
  let sum = 0;
  for (let i = 10; i >= 0; i--) {
    cube.eo[i] = v % 2;
    sum += cube.eo[i];
    v = (v / 2) | 0;
  }
  cube.eo[11] = (2 - (sum % 2)) % 2;
}

// A partial-permutation coordinate over one of the piece lists. The
// tracked pieces are the values lo..hi; the slots watched are
// slotOffset..slotOffset+slotCount-1 of the list. get() ranks the
// position: a = the combination rank of the slots the tracked pieces
// occupy (the t-th tracked piece found, scanning slots upward, adds
// binom(slot, t)), b = the factorial rank of the order the tracked
// pieces appear in. The coordinate is a * (hi-lo+1)! + b.
// set() inverts get(); slots it does not place get -1, which is fine for
// building move tables: a move's effect on the tracked pieces never
// depends on the untracked ones.
function partialPermCoord(isCorner, lo, hi, slotOffset, slotCount) {
  const name = isCorner ? "cp" : "ep";
  const k = hi - lo + 1;
  const factK = FACT[k];
  function get(cube) {
    const perm = cube[name];
    const order = [];
    let a = 0;
    for (let j = 0; j < slotCount; j++) {
      const piece = perm[slotOffset + j];
      if (piece >= lo && piece <= hi) {
        a += binom(j, order.length + 1);
        order.push(piece);
      }
    }
    let b = 0;
    const used = new Array(k).fill(false);
    for (let i = 0; i < k; i++) {
      const rank = order[i] - lo;
      let smaller = 0;
      for (let s = 0; s < rank; s++) if (!used[s]) smaller++;
      b += smaller * FACT[k - 1 - i];
      used[rank] = true;
    }
    return a * factK + b;
  }
  function set(cube, index) {
    const perm = cube[name];
    for (let j = 0; j < perm.length; j++) perm[j] = -1;
    let b = index % factK;
    let a = (index / factK) | 0;
    // The order the tracked pieces appear in, from b's factorial digits.
    const order = new Array(k);
    const free = [];
    for (let s = 0; s < k; s++) free.push(lo + s);
    for (let i = 0; i < k; i++) {
      const digit = (b / FACT[k - 1 - i]) | 0;
      b %= FACT[k - 1 - i];
      order[i] = free.splice(digit, 1)[0];
    }
    // Place them from the top slot down: the last tracked piece's slot
    // is decided by whether a still covers its combination term.
    let x = k - 1;
    for (let j = slotCount - 1; j >= 0 && x >= 0; j--) {
      const c = binom(j, x + 1);
      if (a - c >= 0) {
        perm[slotOffset + j] = order[x];
        a -= c;
        x--;
      }
    }
  }
  return { get, set, size: binom(slotCount, k) * factK };
}

const COORD = {
  twist: { get: twistOf, set: withTwist, size: 2187 },
  flip: { get: flipOf, set: withFlip, size: 2048 },
  urfToDlf: partialPermCoord(true, 0, 5, 0, 8),   // 20160
  urToDf: partialPermCoord(false, 0, 5, 0, 8),    // 20160, halfway only
  urToUl: partialPermCoord(false, 0, 2, 0, 12),   // 1320
  ubToDf: partialPermCoord(false, 3, 5, 0, 12),   // 1320
  frToBr: partialPermCoord(false, 8, 11, 0, 12),  // 11880
};

// The combination part of FRtoBR when the middle-layer edges are home
// (slots 8,9,10,11): binom(8,1)+binom(9,2)+binom(10,3)+binom(11,4) = 494.
const SLICE_HOME_COMB = 494;
// In a halfway position the two edge halves only take values whose
// combination part stays inside slots 0..7: binom(8,3) * 3! = 336 each.
const MERGE_DOMAIN = 336;

function cornerParity(cube) {
  let inversions = 0;
  for (let i = 0; i < 8; i++)
    for (let j = i + 1; j < 8; j++)
      if (cube.cp[j] < cube.cp[i]) inversions++;
  return inversions % 2;
}

// A quarter turn is a 4-cycle of the corners (odd), a half turn is two
// swaps (even): the parity flips exactly on quarter turns.
const PARITY_AFTER = (parity, move) => (move % 3 === 1 ? parity : parity ^ 1);

// ---- Tables ------------------------------------------------------------------

const PHASE2_MOVES = [0, 1, 2, 9, 10, 11, 4, 13, 7, 16]; // U U2 U' D D2 D' R2 L2 F2 B2
const IN_PHASE2 = new Uint8Array(18);
for (const m of PHASE2_MOVES) IN_PHASE2[m] = 1;
const ALL_MOVES = Array.from({ length: 18 }, (_, i) => i);

let T = null;

function buildMoveTable(coord) {
  const table = new Int32Array(coord.size * 18);
  const cube = new Cube();
  for (let v = 0; v < coord.size; v++) {
    // Reset the lists the coordinate reads, then set the coordinate.
    cube.cp = [0, 1, 2, 3, 4, 5, 6, 7]; cube.co = [0, 0, 0, 0, 0, 0, 0, 0];
    cube.ep = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]; cube.eo = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0];
    coord.set(cube, v);
    for (let move = 0; move < 18; move++) {
      const turned = cube.clone().turn(move);
      table[v * 18 + move] = coord.get(turned);
    }
  }
  return table;
}

// Exact distances for a pair of coordinates, by walking outward from
// the solved pair. next(index, move) gives the pair's next index.
function buildPruningTable(size, moves, next) {
  const table = new Uint8Array(size).fill(255);
  const queue = new Int32Array(size);
  let head = 0, tail = 0;
  table[0] = 0;
  queue[tail++] = 0;
  while (head < tail) {
    const cur = queue[head++];
    const dist = table[cur] + 1;
    for (const move of moves) {
      const n = next(cur, move);
      if (table[n] === 255) { table[n] = dist; queue[tail++] = n; }
    }
  }
  return table;
}

export function initTables() {
  if (T) return T;
  const twistMove = buildMoveTable(COORD.twist);
  const flipMove = buildMoveTable(COORD.flip);
  const frToBrMove = buildMoveTable(COORD.frToBr);
  const urfToDlfMove = buildMoveTable(COORD.urfToDlf);
  const urToDfMove = buildMoveTable(COORD.urToDf);
  const urToUlMove = buildMoveTable(COORD.urToUl);
  const ubToDfMove = buildMoveTable(COORD.ubToDf);

  // Merge the two edge halves into URtoDF. Both halves are set on their
  // own cubes (untracked slots are -1); a slot both halves claim makes
  // the pair impossible (-1), otherwise the combined edge list is read
  // back as a URtoDF coordinate.
  const merge = new Int32Array(MERGE_DOMAIN * MERGE_DOMAIN).fill(-1);
  const a = new Cube(), b = new Cube(), both = new Cube();
  for (let x = 0; x < MERGE_DOMAIN; x++) {
    COORD.urToUl.set(a, x);
    for (let y = 0; y < MERGE_DOMAIN; y++) {
      COORD.ubToDf.set(b, y);
      let ok = true;
      for (let i = 0; i < 12; i++) {
        if (a.ep[i] !== -1 && b.ep[i] !== -1) { ok = false; break; }
        both.ep[i] = a.ep[i] !== -1 ? a.ep[i] : b.ep[i];
      }
      if (ok) merge[x * MERGE_DOMAIN + y] = COORD.urToDf.get(both);
    }
  }

  // Pruning tables. Phase 1 pairs the slice combination (FRtoBR / 24)
  // with the twist and with the flip. Phase 2 pairs the slice order
  // (FRtoBR % 24) with each big coordinate and the parity. The solved
  // pair is index 0 in the phase-2 tables by construction of the index
  // layout ((coord * 24 + sliceOrder) * 2 + parity, all zero at home),
  // and in the phase-1 tables the home combination is 494, so those two
  // are seeded by hand instead of by the generic walk.
  const sliceTwist = (() => {
    const size = 495 * 2187;
    const table = new Uint8Array(size).fill(255);
    const queue = new Int32Array(size);
    let head = 0, tail = 0;
    const start = SLICE_HOME_COMB * 2187 + 0;
    table[start] = 0; queue[tail++] = start;
    while (head < tail) {
      const cur = queue[head++];
      const comb = (cur / 2187) | 0, twist = cur % 2187;
      const dist = table[cur] + 1;
      for (const move of ALL_MOVES) {
        const nComb = (frToBrMove[(comb * 24) * 18 + move] / 24) | 0;
        const n = nComb * 2187 + twistMove[twist * 18 + move];
        if (table[n] === 255) { table[n] = dist; queue[tail++] = n; }
      }
    }
    return table;
  })();
  const sliceFlip = (() => {
    const size = 495 * 2048;
    const table = new Uint8Array(size).fill(255);
    const queue = new Int32Array(size);
    let head = 0, tail = 0;
    const start = SLICE_HOME_COMB * 2048 + 0;
    table[start] = 0; queue[tail++] = start;
    while (head < tail) {
      const cur = queue[head++];
      const comb = (cur / 2048) | 0, flip = cur % 2048;
      const dist = table[cur] + 1;
      for (const move of ALL_MOVES) {
        const nComb = (frToBrMove[(comb * 24) * 18 + move] / 24) | 0;
        const n = nComb * 2048 + flipMove[flip * 18 + move];
        if (table[n] === 255) { table[n] = dist; queue[tail++] = n; }
      }
    }
    return table;
  })();
  const sliceUrfParity = buildPruningTable(24 * 20160 * 2, PHASE2_MOVES, (i, move) => {
    const parity = i % 2;
    const sliceOrder = ((i / 2) | 0) % 24;
    const coord = (i / 48) | 0;
    const nSlice = frToBrMove[(SLICE_HOME_COMB * 24 + sliceOrder) * 18 + move] % 24;
    return (urfToDlfMove[coord * 18 + move] * 24 + nSlice) * 2 + PARITY_AFTER(parity, move);
  });
  const sliceUrParity = buildPruningTable(24 * 20160 * 2, PHASE2_MOVES, (i, move) => {
    const parity = i % 2;
    const sliceOrder = ((i / 2) | 0) % 24;
    const coord = (i / 48) | 0;
    const nSlice = frToBrMove[(SLICE_HOME_COMB * 24 + sliceOrder) * 18 + move] % 24;
    return (urToDfMove[coord * 18 + move] * 24 + nSlice) * 2 + PARITY_AFTER(parity, move);
  });

  T = {
    twistMove, flipMove, frToBrMove, urfToDlfMove, urToDfMove, urToUlMove, ubToDfMove,
    merge, sliceTwist, sliceFlip, sliceUrfParity, sliceUrParity,
  };
  return T;
}

// ---- Move sequences allowed at each step --------------------------------------
// Two turns in a row never use the same face (they would merge into one),
// and opposite faces are turned in one fixed order only (U before D,
// R before L, F before B): opposite turns commute, so the other order
// would only revisit the same positions.
function allowedAfter(lastFace) {
  const out = [];
  for (let move = 0; move < 18; move++) {
    const face = (move / 3) | 0;
    if (face === lastFace) continue;
    if (lastFace >= 0 && face % 3 === lastFace % 3 && face < lastFace) continue;
    out.push(move);
  }
  return out;
}
const NEXT1 = Array.from({ length: 7 }, (_, i) => allowedAfter(i - 1));
const NEXT2 = NEXT1.map((list) => list.filter((m) => IN_PHASE2[m]));

// ---- The search ---------------------------------------------------------------
// solveBest(cube, maxLength, budget) with budget = { nodes, limit }.
// Returns the shortest solution found within maxLength moves and the
// node limit, or null when none was found. With firstOnly set, it stops
// at the first solution (the plain two-phase behaviour, used as the
// safety net). Deterministic: same cube, same limits, same answer.
export function solveBest(cube, maxLength, budget, firstOnly = false) {
  const tables = initTables();
  if (cube.isSolved()) return [];
  const flip0 = COORD.flip.get(cube);
  const twist0 = COORD.twist.get(cube);
  const frToBr0 = COORD.frToBr.get(cube);
  const urfToDlf0 = COORD.urfToDlf.get(cube);
  const urToUl0 = COORD.urToUl.get(cube);
  const ubToDf0 = COORD.ubToDf.get(cube);
  const parity0 = cornerParity(cube);

  const path = new Int8Array(64);
  let best = null;
  let bestLen = maxLength + 1;
  let stopped = false;

  const dist1 = (flip, twist, comb) => Math.max(
    tables.sliceFlip[comb * 2048 + flip],
    tables.sliceTwist[comb * 2187 + twist]);
  const dist2 = (urToDf, urfToDlf, sliceOrder, parity) => Math.max(
    tables.sliceUrParity[(urToDf * 24 + sliceOrder) * 2 + parity],
    tables.sliceUrfParity[(urfToDlf * 24 + sliceOrder) * 2 + parity]);

  function phase2(depth, togo, urToDf, urfToDlf, frToBr, parity, lastFace) {
    if (++budget.nodes > budget.limit) { stopped = true; return false; }
    if (togo === 0) return urToDf === 0 && urfToDlf === 0 && frToBr % 24 === 0 && parity === 0;
    if (dist2(urToDf, urfToDlf, frToBr % 24, parity) > togo) return false;
    for (const move of NEXT2[lastFace + 1]) {
      path[depth] = move;
      if (phase2(depth + 1, togo - 1,
        tables.urToDfMove[urToDf * 18 + move],
        tables.urfToDlfMove[urfToDlf * 18 + move],
        tables.frToBrMove[frToBr * 18 + move],
        PARITY_AFTER(parity, move), (move / 3) | 0)) return true;
      if (stopped) return false;
    }
    return false;
  }

  function startPhase2(d1) {
    // Replay the phase-1 moves on the phase-2 coordinates.
    let urfToDlf = urfToDlf0, frToBr = frToBr0, urToUl = urToUl0, ubToDf = ubToDf0, parity = parity0;
    for (let i = 0; i < d1; i++) {
      const move = path[i];
      urfToDlf = tables.urfToDlfMove[urfToDlf * 18 + move];
      frToBr = tables.frToBrMove[frToBr * 18 + move];
      urToUl = tables.urToUlMove[urToUl * 18 + move];
      ubToDf = tables.ubToDfMove[ubToDf * 18 + move];
      parity = PARITY_AFTER(parity, move);
    }
    const urToDf = tables.merge[urToUl * MERGE_DOMAIN + ubToDf];
    if (urToDf < 0) return; // cannot happen at a halfway position
    const lastFace = d1 === 0 ? -1 : (path[d1 - 1] / 3) | 0;
    const low = dist2(urToDf, urfToDlf, frToBr % 24, parity);
    for (let d2 = low; d1 + d2 < bestLen; d2++) {
      if (phase2(d1, d2, urToDf, urfToDlf, frToBr, parity, lastFace)) {
        best = Array.from(path.subarray(0, d1 + d2));
        bestLen = d1 + d2;
        if (firstOnly) stopped = true;
        return;
      }
      if (stopped) return;
    }
  }

  function phase1(depth, togo, flip, twist, frToBr, lastFace) {
    if (++budget.nodes > budget.limit) { stopped = true; return; }
    if (togo === 0) {
      // A halfway position. Skipping the ones whose last move is itself
      // a phase-2 move avoids finding the same split twice (that move
      // could just as well have been phase 2's first).
      if (dist1(flip, twist, (frToBr / 24) | 0) === 0 && (depth === 0 || !IN_PHASE2[path[depth - 1]])) {
        startPhase2(depth);
      }
      return;
    }
    if (dist1(flip, twist, (frToBr / 24) | 0) > togo) return;
    if (depth >= bestLen) return;
    for (const move of NEXT1[lastFace + 1]) {
      path[depth] = move;
      phase1(depth + 1, togo - 1,
        tables.flipMove[flip * 18 + move],
        tables.twistMove[twist * 18 + move],
        tables.frToBrMove[frToBr * 18 + move],
        (move / 3) | 0);
      if (stopped) return;
    }
  }

  const startComb = (frToBr0 / 24) | 0;
  const low1 = dist1(flip0, twist0, startComb);
  for (let d1 = low1; d1 < bestLen && d1 <= maxLength; d1++) {
    phase1(0, d1, flip0, twist0, frToBr0, -1);
    if (stopped) break;
  }
  return best;
}

