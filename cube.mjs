// The cube, in cubie form.
//
// A position is four short lists:
//   cp[i]  which corner piece sits in corner slot i, co[i] how it is twisted
//   ep[i]  which edge piece sits in edge slot i,   eo[i] how it is flipped
// Corner slots and pieces share one numbering, and so do edges:
//   corners  URF UFL ULB UBR DFR DLF DBL DRB      (0..7)
//   edges    UR UF UL UB DR DF DL DB FR FL BL BR  (0..11)
// The solved position is the identity list with all orientations zero.
//
// The input string (cube.txt) lists the 54 stickers face by face in the
// order U, R, F, D, L, B, nine per face, each sticker named by the face
// whose centre colour it matches. The solved string is nine U's, then
// nine R's, and so on.
//
// A move is a number 0..17: face * 3 + kind, with faces U R F D L B in
// that order and kind 0 = clockwise quarter turn, 1 = half turn,
// 2 = counter-clockwise quarter turn, each as seen looking at that face.
// Every move counts once: the half-turn metric the checker uses.

export const FACE_NAMES = ["U", "R", "F", "D", "L", "B"];
export const MOVE_NAMES = [];
for (const face of FACE_NAMES) MOVE_NAMES.push(face, face + "2", face + "'");

// The six clockwise quarter turns. Each row says, for every slot, which
// slot's piece arrives there (the cp/ep lists) and how the arriving
// piece's orientation changes (the co/eo lists). A turn cycles the four
// corners and the four edges of its layer; pieces whose reference
// direction the turn tilts pick up a twist or a flip.
const QUARTER_TURNS = [
  // U: the top layer cycles. U and D turns twist and flip nothing.
  { cp: [3, 0, 1, 2, 4, 5, 6, 7], co: [0, 0, 0, 0, 0, 0, 0, 0],
    ep: [3, 0, 1, 2, 4, 5, 6, 7, 8, 9, 10, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  // R: the right layer cycles; its corners twist, its edges do not flip.
  { cp: [4, 1, 2, 0, 7, 5, 6, 3], co: [2, 0, 0, 1, 1, 0, 0, 2],
    ep: [8, 1, 2, 3, 11, 5, 6, 7, 4, 9, 10, 0], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  // F: the front layer cycles; corners twist and edges flip.
  { cp: [1, 5, 2, 3, 0, 4, 6, 7], co: [1, 2, 0, 0, 2, 1, 0, 0],
    ep: [0, 9, 2, 3, 4, 8, 6, 7, 1, 5, 10, 11], eo: [0, 1, 0, 0, 0, 1, 0, 0, 1, 1, 0, 0] },
  // D: the bottom layer cycles, no orientation changes.
  { cp: [0, 1, 2, 3, 5, 6, 7, 4], co: [0, 0, 0, 0, 0, 0, 0, 0],
    ep: [0, 1, 2, 3, 5, 6, 7, 4, 8, 9, 10, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  // L: the left layer cycles; its corners twist.
  { cp: [0, 2, 6, 3, 4, 1, 5, 7], co: [0, 1, 2, 0, 0, 2, 1, 0],
    ep: [0, 1, 10, 3, 4, 5, 9, 7, 8, 2, 6, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  // B: the back layer cycles; corners twist and the U/D edges flip.
  { cp: [0, 1, 3, 7, 4, 5, 2, 6], co: [0, 0, 1, 2, 0, 0, 2, 1],
    ep: [0, 1, 2, 11, 4, 5, 6, 10, 8, 9, 3, 7], eo: [0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 1, 1] },
];

// Compose two move tables: first `a`, then `b`. A table sends each slot
// to the slot its new piece comes from, so the composed table follows b's
// source through a, and the orientation changes add along the way.
function composeMoves(a, b) {
  const cp = new Array(8), co = new Array(8), ep = new Array(12), eo = new Array(12);
  for (let i = 0; i < 8; i++) {
    cp[i] = a.cp[b.cp[i]];
    co[i] = (a.co[b.cp[i]] + b.co[i]) % 3;
  }
  for (let i = 0; i < 12; i++) {
    ep[i] = a.ep[b.ep[i]];
    eo[i] = (a.eo[b.ep[i]] + b.eo[i]) % 2;
  }
  return { cp, co, ep, eo };
}

// All 18 moves: for each face, its quarter turn, its half turn (the
// quarter turn composed with itself) and its three-quarter turn.
export const MOVES = [];
for (let face = 0; face < 6; face++) {
  let acc = null;
  for (let kind = 0; kind < 3; kind++) {
    acc = acc === null ? QUARTER_TURNS[face] : composeMoves(acc, QUARTER_TURNS[face]);
    MOVES.push(acc);
  }
}

// The inverse of a single move: same face; quarter and three-quarter
// turns swap; a half turn is its own inverse.
export function inverseMove(move) {
  const kind = move % 3;
  return move - kind + (kind === 1 ? 1 : kind === 0 ? 2 : 0);
}

// The move list that undoes a whole solution: reverse it and invert
// every move.
export function invertSolution(moves) {
  const out = new Array(moves.length);
  for (let i = 0; i < moves.length; i++) out[i] = inverseMove(moves[moves.length - 1 - i]);
  return out;
}

// Sticker bookkeeping for the facelet string. The index of face F's n-th
// sticker (1-based, row by row as the face is seen from outside, with U
// on top for the side faces and F at the top of D's picture, so D's
// first row is its front row) is 9 * (position of F in URFDLB) + n - 1.
// A corner slot's stickers are listed starting from its U- or D-face
// sticker and going clockwise as seen from outside that corner; an edge
// slot's from its U/D sticker if it has one, else its F/B sticker. The
// HOME lists name each piece by the stickers it shows when solved, in
// the same starting order, which is what makes orientation well-defined:
// a corner's twist is how far its U/D sticker has rotated away from the
// slot's U/D sticker position.
const at = (face, n) => 9 * FACE_NAMES.indexOf(face) + n - 1;
const CORNER_STICKERS = [
  [at("U", 9), at("R", 1), at("F", 3)],
  [at("U", 7), at("F", 1), at("L", 3)],
  [at("U", 1), at("L", 1), at("B", 3)],
  [at("U", 3), at("B", 1), at("R", 3)],
  [at("D", 3), at("F", 9), at("R", 7)],
  [at("D", 1), at("L", 9), at("F", 7)],
  [at("D", 7), at("B", 9), at("L", 7)],
  [at("D", 9), at("R", 9), at("B", 7)],
];
const CORNER_HOME = ["URF", "UFL", "ULB", "UBR", "DFR", "DLF", "DBL", "DRB"];
const EDGE_STICKERS = [
  [at("U", 6), at("R", 2)],
  [at("U", 8), at("F", 2)],
  [at("U", 4), at("L", 2)],
  [at("U", 2), at("B", 2)],
  [at("D", 6), at("R", 8)],
  [at("D", 2), at("F", 8)],
  [at("D", 4), at("L", 8)],
  [at("D", 8), at("B", 8)],
  [at("F", 6), at("R", 4)],
  [at("F", 4), at("L", 6)],
  [at("B", 6), at("L", 4)],
  [at("B", 4), at("R", 6)],
];
const EDGE_HOME = ["UR", "UF", "UL", "UB", "DR", "DF", "DL", "DB", "FR", "FL", "BL", "BR"];

export class Cube {
  constructor(other) {
    if (other) {
      this.cp = other.cp.slice(); this.co = other.co.slice();
      this.ep = other.ep.slice(); this.eo = other.eo.slice();
    } else {
      this.cp = [0, 1, 2, 3, 4, 5, 6, 7];
      this.co = [0, 0, 0, 0, 0, 0, 0, 0];
      this.ep = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11];
      this.eo = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0];
    }
  }

  clone() { return new Cube(this); }

  // Turn one face, in place; returns this for chaining.
  turn(move) {
    const t = MOVES[move];
    const cp = new Array(8), co = new Array(8), ep = new Array(12), eo = new Array(12);
    for (let i = 0; i < 8; i++) { cp[i] = this.cp[t.cp[i]]; co[i] = (this.co[t.cp[i]] + t.co[i]) % 3; }
    for (let i = 0; i < 12; i++) { ep[i] = this.ep[t.ep[i]]; eo[i] = (this.eo[t.ep[i]] + t.eo[i]) % 2; }
    this.cp = cp; this.co = co; this.ep = ep; this.eo = eo;
    return this;
  }

  apply(moves) { for (const m of moves) this.turn(m); return this; }

  isSolved() {
    for (let i = 0; i < 8; i++) if (this.cp[i] !== i || this.co[i] !== 0) return false;
    for (let i = 0; i < 12; i++) if (this.ep[i] !== i || this.eo[i] !== 0) return false;
    return true;
  }

  // The inverse position. If this cube is what a scramble produced, the
  // inverse is what the same scramble, read backwards with every turn
  // flipped, produces. A corner that sits in slot i with twist t sits in
  // the inverse in the slot of its own home, with twist -t; an edge flip
  // is its own inverse, so flips carry over unchanged.
  inverse() {
    const out = new Cube();
    for (let i = 0; i < 8; i++) {
      out.cp[this.cp[i]] = i;
      out.co[this.cp[i]] = (3 - this.co[i]) % 3;
    }
    for (let i = 0; i < 12; i++) {
      out.ep[this.ep[i]] = i;
      out.eo[this.ep[i]] = this.eo[i];
    }
    return out;
  }

  toFacelets() {
    const out = new Array(54);
    for (let f = 0; f < 6; f++) out[9 * f + 4] = FACE_NAMES[f];
    for (let i = 0; i < 8; i++)
      for (let n = 0; n < 3; n++)
        out[CORNER_STICKERS[i][(n + this.co[i]) % 3]] = CORNER_HOME[this.cp[i]][n];
    for (let i = 0; i < 12; i++)
      for (let n = 0; n < 2; n++)
        out[EDGE_STICKERS[i][(n + this.eo[i]) % 2]] = EDGE_HOME[this.ep[i]][n];
    return out.join("");
  }

  // Read a facelet string into cubie form; null when the string cannot
  // be a real cube. A corner's twist is found by locating its U- or
  // D-coloured sticker among the slot's three stickers (every corner
  // piece has exactly one), which fixes the piece and the twist at once.
  static fromFacelets(text) {
    if (typeof text !== "string" || !/^[URFDLB]{54}$/.test(text)) return null;
    for (let f = 0; f < 6; f++) if (text[9 * f + 4] !== FACE_NAMES[f]) return null;
    const cube = new Cube();
    const seenCorners = new Set(), seenEdges = new Set();
    for (let i = 0; i < 8; i++) {
      let twist = 0;
      while (twist < 3 && text[CORNER_STICKERS[i][twist]] !== "U" && text[CORNER_STICKERS[i][twist]] !== "D") twist++;
      if (twist === 3) return null;
      const first = text[CORNER_STICKERS[i][twist]];
      const second = text[CORNER_STICKERS[i][(twist + 1) % 3]];
      const third = text[CORNER_STICKERS[i][(twist + 2) % 3]];
      const piece = CORNER_HOME.findIndex((h) => h[0] === first && h[1] === second && h[2] === third);
      if (piece < 0 || seenCorners.has(piece)) return null;
      seenCorners.add(piece);
      cube.cp[i] = piece; cube.co[i] = twist;
    }
    for (let i = 0; i < 12; i++) {
      const a = text[EDGE_STICKERS[i][0]], b = text[EDGE_STICKERS[i][1]];
      let piece = EDGE_HOME.findIndex((h) => h[0] === a && h[1] === b);
      let flip = 0;
      if (piece < 0) { piece = EDGE_HOME.findIndex((h) => h[0] === b && h[1] === a); flip = 1; }
      if (piece < 0 || seenEdges.has(piece)) return null;
      seenEdges.add(piece);
      cube.ep[i] = piece; cube.eo[i] = flip;
    }
    return cube;
  }
}

// ---- Whole-cube rotations -------------------------------------------------
// A rotation turns the whole cube in space. Every sticker has a place on
// the surface and an outward direction; a rotation (a 3x3 signed
// permutation matrix with determinant +1, of which there are exactly 24)
// moves both. Enumerating those matrices gives, for each rotation, a
// permutation of the 54 stickers and a renaming of the six faces.
//
// rotateFacelets turns the cube in space AND renames the colours by the
// same rotation, so the centres stay home and the result is an ordinary
// cube position again: the same cube seen from another side. The
// two-phase search always works around the U/D axis, so a view that puts
// a different axis vertical gives it a genuinely different search, and
// translating the view's answer back through the face renaming solves
// the original cube.

// For each face: its outward normal, and the two sideways axes its
// picture's rows and columns run along (rows go top to bottom of the
// picture as the face is seen from outside, U on top for side faces).
function stickerGeometry() {
  const faces = [
    { n: [0, 1, 0], row: [0, 0, 1], col: [1, 0, 0] },   // U: rows B->F, cols L->R
    { n: [1, 0, 0], row: [0, -1, 0], col: [0, 0, -1] }, // R: rows U->D, cols F->B
    { n: [0, 0, 1], row: [0, -1, 0], col: [1, 0, 0] },  // F: rows U->D, cols L->R
    { n: [0, -1, 0], row: [0, 0, -1], col: [1, 0, 0] }, // D: rows F->B, cols L->R
    { n: [-1, 0, 0], row: [0, -1, 0], col: [0, 0, 1] }, // L: rows U->D, cols B->F
    { n: [0, 0, -1], row: [0, -1, 0], col: [-1, 0, 0] }, // B: rows U->D, cols R->L
  ];
  const spots = [];
  for (let f = 0; f < 6; f++) {
    const { n, row, col } = faces[f];
    for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) {
      const pos = [0, 1, 2].map((a) => n[a] + row[a] * (r - 1) + col[a] * (c - 1));
      spots.push({ pos, normal: n.slice() });
    }
  }
  return spots;
}

function applyMatrix(m, v) {
  return [
    m[0][0] * v[0] + m[0][1] * v[1] + m[0][2] * v[2],
    m[1][0] * v[0] + m[1][1] * v[1] + m[1][2] * v[2],
    m[2][0] * v[0] + m[2][1] * v[1] + m[2][2] * v[2],
  ];
}

function det3(m) {
  return m[0][0] * (m[1][1] * m[2][2] - m[1][2] * m[2][1])
       - m[0][1] * (m[1][0] * m[2][2] - m[1][2] * m[2][0])
       + m[0][2] * (m[1][0] * m[2][1] - m[1][1] * m[2][0]);
}

const FACE_BY_NORMAL = new Map([
  ["0,1,0", 0], ["1,0,0", 1], ["0,0,1", 2], ["0,-1,0", 3], ["-1,0,0", 4], ["0,0,-1", 5],
]);
const FACE_NORMALS = [[0, 1, 0], [1, 0, 0], [0, 0, 1], [0, -1, 0], [-1, 0, 0], [0, 0, -1]];

export const ROTATIONS = (() => {
  const spots = stickerGeometry();
  const keyOf = (pos, normal) => pos.join(",") + "|" + normal.join(",");
  const slotByKey = new Map(spots.map((s, i) => [keyOf(s.pos, s.normal), i]));
  const perms = [[0, 1, 2], [0, 2, 1], [1, 0, 2], [1, 2, 0], [2, 0, 1], [2, 1, 0]];
  const rotations = [];
  for (const perm of perms) {
    for (let signs = 0; signs < 8; signs++) {
      const s = [signs & 1 ? -1 : 1, signs & 2 ? -1 : 1, signs & 4 ? -1 : 1];
      const m = [[0, 0, 0], [0, 0, 0], [0, 0, 0]];
      for (let row = 0; row < 3; row++) m[row][perm[row]] = s[row];
      if (det3(m) !== 1) continue;
      // stickerPerm[i] = which old sticker lands on slot i. Found by
      // rotating slot i's geometry backwards (the transpose is the
      // inverse of a rotation matrix) and looking the result up.
      const stickerPerm = new Array(54);
      for (let i = 0; i < 54; i++) {
        const back = (v) => [0, 1, 2].map((a) => m[0][a] * v[0] + m[1][a] * v[1] + m[2][a] * v[2]);
        stickerPerm[i] = slotByKey.get(keyOf(back(spots[i].pos), back(spots[i].normal)));
      }
      // faceMap[f] = the face that face f becomes under the rotation;
      // faceBack is its inverse, for translating an answer back.
      const faceMap = new Array(6), faceBack = new Array(6);
      for (let f = 0; f < 6; f++) {
        faceMap[f] = FACE_BY_NORMAL.get(applyMatrix(m, FACE_NORMALS[f]).join(","));
        faceBack[faceMap[f]] = f;
      }
      rotations.push({ stickerPerm, faceMap, faceBack });
    }
  }
  return rotations;
})();

// The facelet string of `text` after turning the whole cube by `rot`
// and renaming the colours by the same rotation (see the note above).
export function rotateFacelets(text, rot) {
  const out = new Array(54);
  for (let i = 0; i < 54; i++) {
    const letter = text[rot.stickerPerm[i]];
    out[i] = FACE_NAMES[rot.faceMap[FACE_NAMES.indexOf(letter)]];
  }
  return out.join("");
}

// Translate moves written in the rotated frame back to the original
// frame: a turn of face f in the view is a turn of the face the inverse
// renaming assigns to f, with the same kind.
export function unrotateMoves(moves, rot) {
  return moves.map((m) => rot.faceBack[(m / 3) | 0] * 3 + (m % 3));
}

// The order the views are tried in: the plain view first, then the views
// that put a different face on top (they change the axis the search works
// around, so they differ the most), then the remaining spins around the
// same axis. Fixed, which keeps the whole run deterministic. The entries
// are the rotation objects themselves.
export const ROTATION_ORDER = (() => {
  const identity = [], axisChanging = [], rest = [];
  ROTATIONS.forEach((rot) => {
    const isIdentity = rot.stickerPerm.every((v, j) => v === j);
    if (isIdentity) identity.push(rot);
    else if (rot.faceBack[0] !== 0) axisChanging.push(rot);
    else rest.push(rot);
  });
  return [...identity, ...axisChanging, ...rest];
})();
