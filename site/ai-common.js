import { chooseSearchMove } from './ab-search.js?v=1.9.17';
import { EMPTY } from './game.js?v=1.9.17';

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
