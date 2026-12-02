import { chooseSearchMove } from './ab-search.js?v=1.9.19';
import { EMPTY, BLACK, WHITE } from './game.js?v=1.9.19';
import { analyzeGroups } from './game.js?v=1.9.19';

export function ownEyePoints(board, size, color) {
  const seen = new Uint8Array(board.length);
  const eyes = new Set();
  for (let start = 0; start < board.length; start += 1) {
    if (board[start] !== EMPTY || seen[start]) continue;
    const queue = [start];
    seen[start] = 1;
    const cells = [];
    let bad = false;
    for (let head = 0; head < queue.length; head += 1) {
      const cell = queue[head];
      cells.push(cell);
      const row = Math.floor(cell / size);
      const col = cell % size;
      for (const [dr, dc] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) {
        const nr = row + dr;
        const nc = col + dc;
        if (nr < 0 || nr >= size || nc < 0 || nc >= size) { bad = true; continue; }
        const next = nr * size + nc;
        if (board[next] === EMPTY) {
          if (!seen[next]) { seen[next] = 1; queue.push(next); }
        } else if (board[next] !== color) {
          bad = true;
        }
      }
    }
    if (!bad) for (const cell of cells) eyes.add(cell);
  }
  return eyes;
}

function diagonalOwnConnect(board, size, move, color) {
  const row = Math.floor(move / size);
  const col = move % size;
  const pairs = [
    [[-1, 0], [0, -1], [-1, -1]],
    [[-1, 0], [0, 1], [-1, 1]],
    [[1, 0], [0, -1], [1, -1]],
    [[1, 0], [0, 1], [1, 1]],
  ];
  for (const [[dr1, dc1], [dr2, dc2], [ar, ac]] of pairs) {
    const r1 = row + dr1;
    const c1 = col + dc1;
    const r2 = row + dr2;
    const c2 = col + dc2;
    const ar2 = row + ar;
    const ac2 = col + ac;
    if (r1 < 0 || r1 >= size || c1 < 0 || c1 >= size) continue;
    if (r2 < 0 || r2 >= size || c2 < 0 || c2 >= size) continue;
    if (ar2 < 0 || ar2 >= size || ac2 < 0 || ac2 >= size) continue;
    if (board[r1 * size + c1] !== color || board[r2 * size + c2] !== color) continue;
    if (board[ar2 * size + ac2] !== EMPTY) continue;
    return { alt: ar2 * size + ac2, a: r1 * size + c1, b: r2 * size + c2 };
  }
  return null;
}

function opponentNear(board, size, index, opponent) {
  const r = Math.floor(index / size);
  const c = index % size;
  for (const [dr, dc] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) {
    const nr = r + dr;
    const nc = c + dc;
    if (nr < 0 || nr >= size || nc < 0 || nc >= size) continue;
    if (board[nr * size + nc] === opponent) return true;
  }
  return false;
}

function libertyCount(board, size, groupId, groupIndex) {
  const seen = new Set();
  for (let i = 0; i < board.length; i += 1) {
    if (groupIndex[i] !== groupId) continue;
    const r = Math.floor(i / size), c = i % size;
    for (const [dr, dc] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) {
      const nr = r + dr, nc = c + dc;
      if (nr < 0 || nr >= size || nc < 0 || nc >= size) continue;
      if (board[nr * size + nc] === EMPTY) seen.add(nr * size + nc);
    }
  }
  return seen.size;
}

function isNonForcedSelfConnect(board, size, move, color) {
  const pair = diagonalOwnConnect(board, size, move, color);
  if (!pair) return false;
  const analysis = analyzeGroups(board, size);
  const ga = analysis.groupIndex[pair.a];
  const gb = analysis.groupIndex[pair.b];
  if (ga === gb) return false;
  const opponent = color === BLACK ? WHITE : BLACK;
  if (opponentNear(board, size, move, opponent) || opponentNear(board, size, pair.alt, opponent)) return false;
  return libertyCount(board, size, ga, analysis.groupIndex) >= 2 && libertyCount(board, size, gb, analysis.groupIndex) >= 2;
}

export function filterWastedConnects(candidates, board, size, color) {
  const safe = candidates.filter((candidate) => !isNonForcedSelfConnect(board, size, candidate.move, color));
  return safe.length ? safe : candidates;
}

export function filterOwnEyes(candidates, board, size, color) {
  const eyes = ownEyePoints(board, size, color);
  const safe = candidates.filter((candidate) => candidate.move >= 0 && !eyes.has(candidate.move));
  return safe.length ? safe : candidates;
}

export function chooseCanonicalMove(board, color, { size, komi, timeMs = 400, maxDepth = 12, ttBits = 12 } = {}) {
  const result = chooseSearchMove(board, color, { size, komi, timeMs, maxDepth, ttBits });
  const roots = Array.isArray(result.rootScores) ? result.rootScores : [];
  const safe = filterOwnEyes(roots, board, size, color);
  const best = safe[0];
  if (best && best.move >= 0) return { ...result, move: best.move, score: best.score, rootScores: roots };
  return result;
}
