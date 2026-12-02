import { analyzeGroups, judgeScores, BLACK, WHITE, EMPTY } from './game.js?v=1.9.19';
import { chooseCanonicalMove, filterOwnEyes, filterWastedConnects } from './ai-common.js?v=1.9.19';

const neighborsOf = (index, size) => {
  const row = Math.floor(index / size);
  const col = index % size;
  const out = [];
  if (row > 0) out.push(index - size);
  if (row + 1 < size) out.push(index + size);
  if (col > 0) out.push(index - 1);
  if (col + 1 < size) out.push(index + 1);
  return out;
};

const countEmpty = (board) => board.reduce((sum, value) => sum + (value === EMPTY ? 1 : 0), 0);

function neutralPoints(board, size) {
  const analysis = analyzeGroups(board, size);
  const out = [];
  for (let index = 0; index < board.length; index += 1) {
    if (board[index] !== EMPTY) continue;
    const black = new Set();
    const white = new Set();
    for (const next of neighborsOf(index, size)) {
      if (board[next] === BLACK) black.add(analysis.groupIndex[next]);
      else if (board[next] === WHITE) white.add(analysis.groupIndex[next]);
    }
    if (black.size === 1 && white.size === 1) out.push(index);
  }
  return out;
}

function doubleNewPoints(board, size) {
  const analysis = analyzeGroups(board, size);
  const out = [];
  for (let index = 0; index < board.length; index += 1) {
    if (board[index] !== EMPTY) continue;
    const black = new Set();
    const white = new Set();
    for (const next of neighborsOf(index, size)) {
      if (board[next] === BLACK) black.add(analysis.groupIndex[next]);
      else if (board[next] === WHITE) white.add(analysis.groupIndex[next]);
    }
    const blackDelta = black.size === 0 ? 1 : 1 - black.size;
    const whiteDelta = white.size === 0 ? 1 : 1 - white.size;
    if (blackDelta === 1 && whiteDelta === 1) out.push(index);
  }
  return out;
}

function solveStructured(board, starter, size, komi, timeLimit) {
  const work = board.slice();
  const neutral = neutralPoints(board, size);
  const neutralSet = new Set(neutral);
  const doubles = doubleNewPoints(board, size);
  const paired = new Set();
  for (let i = 0; i + 1 < doubles.length; i += 2) {
    paired.add(doubles[i]);
    paired.add(doubles[i + 1]);
  }
  const skip = new Set([...neutralSet, ...paired]);
  const residual = [];
  for (let index = 0; index < board.length; index += 1) {
    if (board[index] === EMPTY && !skip.has(index)) residual.push(index);
  }
  const started = performance.now();
  const tt = new Map();
  let nodes = 0;
  let timedOut = false;
  let bestMove = -2;

  const terminal = () => {
    const analysis = analyzeGroups(work, size);
    const result = judgeScores({ black: analysis.black, white: analysis.white }, komi);
    return result.adjustedScores.black - result.adjustedScores.white;
  };

  const order = () => {
    const analysis = analyzeGroups(work, size);
    const out = [];
    for (const index of residual) {
      if (work[index] !== EMPTY) continue;
      const groups = new Set();
      for (const next of neighborsOf(index, size)) {
        if (work[next] === BLACK || work[next] === WHITE) groups.add(analysis.groupIndex[next]);
      }
      out.push([index, groups.size]);
    }
    return out.sort((a, b) => b[1] - a[1]);
  };

  function search(player, remaining, passes, alpha, beta, depth) {
    nodes += 1;
    if ((nodes & 2047) === 0 && performance.now() - started > timeLimit) {
      timedOut = true;
      return 0;
    }
    if (!remaining.length) return terminal();
    const key = work.join('') + '|' + player + '|' + passes;
    const cached = tt.get(key);
    if (cached !== undefined) return cached;
    const ordered = order();
    let best = player === WHITE ? -Infinity : Infinity;
    for (const [index] of ordered) {
      work[index] = player;
      const rest = remaining.filter((value) => value !== index);
      const value = search(player === BLACK ? WHITE : BLACK, rest, passes, alpha, beta, depth + 1);
      work[index] = EMPTY;
      if (timedOut) return best;
      if (player === WHITE) {
        if (value > best) { best = value; if (depth === 0) bestMove = index; }
        if (best > alpha) alpha = best;
      } else {
        if (value < best) { best = value; if (depth === 0) bestMove = index; }
        if (best < beta) beta = best;
      }
      if (alpha >= beta) break;
    }
    if (!timedOut && passes > 0) {
      const value = search(player === BLACK ? WHITE : BLACK, remaining, passes - 1, alpha, beta, depth + 1);
      if (!timedOut) {
        if (player === WHITE) { if (value > best) { best = value; if (depth === 0) bestMove = -1; } }
        else if (value < best) { best = value; if (depth === 0) bestMove = -1; }
      }
    }
    if (!timedOut) tt.set(key, best);
    return best;
  }

  const score = search(starter, residual, neutral.length, -Infinity, Infinity, 0);
  return { solved: !timedOut, score, winner: score === 0 ? null : score < 0 ? BLACK : WHITE, isDraw: score === 0, margin: Math.abs(score), bestMove: timedOut ? -1 : bestMove, nodes, ms: performance.now() - started, empty: countEmpty(board) };
}

function chooseRolloutMove(board, size, color) {
  const analysis = analyzeGroups(board, size);
  const entries = [];
  for (let index = 0; index < board.length; index += 1) {
    if (board[index] !== EMPTY) continue;
    const own = new Set();
    const opponent = new Set();
    for (const next of neighborsOf(index, size)) {
      if (board[next] === color) own.add(analysis.groupIndex[next]);
      else if (board[next] === (color === BLACK ? WHITE : BLACK)) opponent.add(analysis.groupIndex[next]);
    }
    const delta = own.size === 0 ? 1 : 1 - own.size;
    const opponentDelta = opponent.size === 0 ? 1 : 1 - opponent.size;
    entries.push({ index, priority: delta + opponentDelta * 0.35 });
  }
  if (!entries.length) return -1;
  entries.sort((a, b) => a.priority - b.priority);
  const bestPriority = entries[0].priority;
  const best = entries.filter((entry) => entry.priority === bestPriority);
  if (Math.random() < 0.08) return entries[Math.floor(Math.random() * entries.length)].index;
  return best[Math.floor(Math.random() * best.length)].index;
}

function rootCandidates(board, size, color) {
  const analysis = analyzeGroups(board, size);
  const entries = [];
  for (let index = 0; index < board.length; index += 1) {
    if (board[index] !== EMPTY) continue;
    const own = new Set();
    const opponent = new Set();
    for (const next of neighborsOf(index, size)) {
      if (board[next] === color) own.add(analysis.groupIndex[next]);
      else if (board[next] === (color === BLACK ? WHITE : BLACK)) opponent.add(analysis.groupIndex[next]);
    }
    const delta = own.size === 0 ? 1 : 1 - own.size;
    const opponentDelta = opponent.size === 0 ? 1 : 1 - opponent.size;
    entries.push({ index, priority: delta + opponentDelta * 0.35 });
  }
  entries.sort((a, b) => a.priority - b.priority || a.index - b.index);
  return entries.slice(0, 8);
}

function simulateOutcome(board, starter, size, komi) {
  const copy = board.slice();
  let player = starter === BLACK ? WHITE : BLACK;
  let guard = size * size + 4;
  while (guard-- > 0) {
    const move = chooseRolloutMove(copy, size, player);
    if (move < 0) break;
    copy[move] = player;
    player = player === BLACK ? WHITE : BLACK;
  }
  const analysis = analyzeGroups(copy, size);
  return judgeScores({ black: analysis.black, white: analysis.white }, komi).winner;
}

function estimateCandidates(board, starter, size, komi, timeLimit) {
  const started = performance.now();
  const deadline = started + timeLimit;
  const roots = rootCandidates(board, size, starter);
  const stats = roots.map((root) => ({ index: root.index, samples: 0, currentWins: 0, blackWins: 0, whiteWins: 0, draws: 0 }));
  const runOne = (item) => {
    const next = board.slice();
    next[item.index] = starter;
    const winner = simulateOutcome(next, starter, size, komi);
    item.samples += 1;
    if (winner === starter) item.currentWins += 1;
    if (winner === BLACK) item.blackWins += 1;
    else if (winner === WHITE) item.whiteWins += 1;
    else item.draws += 1;
  };
  for (const item of stats) {
    while (item.samples < 8 && performance.now() < deadline) runOne(item);
  }
  let progressed = true;
  while (progressed && performance.now() < deadline) {
    progressed = false;
    for (const item of stats) {
      if (performance.now() >= deadline) break;
      runOne(item);
      progressed = true;
    }
  }
  const results = stats
    .filter((item) => item.samples > 0)
    .map((item) => ({
      index: item.index,
      samples: item.samples,
      currentRate: item.currentWins / item.samples,
      blackRate: item.blackWins / item.samples,
      whiteRate: item.whiteWins / item.samples,
      drawRate: item.draws / item.samples,
    }))
    .sort((a, b) => b.currentRate - a.currentRate || b.blackRate - a.blackRate);
  const best = results[0] || { index: -1, samples: 0, currentRate: 0, blackRate: 0, whiteRate: 0, drawRate: 0 };
  const total = stats.reduce((sum, item) => sum + item.samples, 0);
  return { candidates: results.slice(0, 3), best, samples: total, ms: performance.now() - started, empty: countEmpty(board) };
}

function ownConnectMove(board, size, move, color) {
  const row = Math.floor(move / size);
  const col = move % size;
  const pairs = [[[-1, 0], [0, -1]], [[-1, 0], [0, 1]], [[1, 0], [0, -1]], [[1, 0], [0, 1]]];
  for (const [[dr1, dc1], [dr2, dc2]] of pairs) {
    const r1 = row + dr1, c1 = col + dc1, r2 = row + dr2, c2 = col + dc2;
    if (r1 < 0 || r1 >= size || c1 < 0 || c1 >= size) continue;
    if (r2 < 0 || r2 >= size || c2 < 0 || c2 >= size) continue;
    if (board[r1 * size + c1] === color && board[r2 * size + c2] === color) return true;
  }
  return false;
}

function opponentContact(board, size, move, color) {
  const row = Math.floor(move / size), col = move % size;
  const opponent = color === 1 ? 2 : 1;
  for (const [dr, dc] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) {
    const nr = row + dr, nc = col + dc;
    if (nr >= 0 && nr < size && nc >= 0 && nc < size && board[nr * size + nc] === opponent) return true;
  }
  return false;
}

function diversifyCandidates(candidates, board, size, color) {
  const marked = candidates.map((candidate) => {
    const move = candidate.move ?? candidate.index;
    const self = ownConnectMove(board, size, move, color);
    const contact = opponentContact(board, size, move, color);
    return { ...candidate, index: move, move, kind: self ? '自粘' : contact ? '接触' : '外侧' };
  });
  const picked = [];
  const add = (candidate) => {
    if (!candidate || picked.some((x) => x.index === candidate.index) || picked.length >= 5) return;
    picked.push(candidate);
  };
  add(marked[0]);
  add(marked.find((c) => c.kind !== '自粘'));
  add(marked.find((c) => c.kind === '接触'));
  for (const c of marked) add(c);
  return picked.slice(0, 5);
}

function analyzeAbCandidates(board, starter, size, komi, timeLimit) {
  const started = performance.now();
  const result = chooseCanonicalMove(board, starter, {
    size,
    komi,
    timeMs: timeLimit,
    maxDepth: 12,
    ttBits: 16,
  });
  let roots = Array.isArray(result.rootScores) ? result.rootScores : [];
  if (!roots.length && result.move >= 0) roots = [{ move: result.move, score: result.score }];
  const filtered = filterOwnEyes(roots, board, size, starter);
  const candidates = diversifyCandidates(filtered, board, size, starter).map((root) => ({
    index: root.move,
    score: root.score / 1000,
    depth: result.depth,
    nodes: result.nodes,
    kind: root.kind,
  }));
  return {
    candidates,
    ms: performance.now() - started,
    totalNodes: result.nodes,
    rootCount: filtered.length,
  };
}


export function analyzePosition(board, starter, size, komi, options = {}) {
  const empty = countEmpty(board);
  if (empty === 0) {
    const analysis = analyzeGroups(board, size);
    const result = judgeScores({ black: analysis.black, white: analysis.white }, komi);
    return { kind: 'exact', winner: result.winner, isDraw: result.isDraw, margin: Math.abs(result.adjustedScores.black - result.adjustedScores.white), empty: 0, ms: 0 };
  }
  const exactLimit = options.exactLimit ?? 2500;
  if (empty <= 36) {
    const exact = solveStructured(board, starter, size, komi, exactLimit);
    if (exact.solved) return { kind: 'exact', ...exact };
  }
  const ab = analyzeAbCandidates(board, starter, size, komi, options.abLimit ?? 5000);
  if (!ab.candidates.length) {
    const estimate = estimateCandidates(board, starter, size, komi, options.estimateLimit ?? 2000);
    return { kind: 'estimate', ...estimate, blackRate: estimate.best.blackRate, whiteRate: estimate.best.whiteRate, drawRate: estimate.best.drawRate, empty };
  }
  const estimate = estimateCandidates(board, starter, size, komi, options.estimateLimit ?? 1800);
  return {
    kind: 'hybrid',
    abCandidates: ab.candidates,
    abMs: ab.ms,
    abNodes: ab.totalNodes,
    abRootCount: ab.rootCount,
    ...estimate,
    blackRate: estimate.best.blackRate,
    whiteRate: estimate.best.whiteRate,
    drawRate: estimate.best.drawRate,
    empty,
  };
}
