import {
  BLACK,
  WHITE,
  EMPTY,
  analyzeGroups,
  coordinateLabel,
  colorName,
  createGame,
  formatNumber,
  judgeScores,
} from './game.js?v=1.9.22';
import { createT8Client } from './t8-client.js?v=f18-6';

const $ = (selector) => document.querySelector(selector);
const dom = {
  board: $('#aiBoard'),
  coordTop: $('#aiCoordTop'),
  coordLeft: $('#aiCoordLeft'),
  size: $('#aiSize'),
  side: $('#aiSide'),
  levelHint: $('#aiLevelHint'),
  lead: $('#aiLead'),
  engineName: $('#aiEngineName'),
  footerEngine: $('#aiFooterEngine'),
  newGame: $('#aiNew'),
  undo: $('#aiUndo'),
  tryBtn: $('#aiTry'),
  save: $('#aiSave'),
  tryBar: $('#aiTryBar'),
  tryInfo: $('#aiTryInfo'),
  tryUndo: $('#aiTryUndo'),
  tryReset: $('#aiTryReset'),
  status: $('#aiStatus'),
  statusBox: $('#aiStatusBox'),
  result: $('#aiResult'),
  gameLabel: $('#aiGameLabel'),
  black: $('#aiBlack'),
  white: $('#aiWhite'),
  turn: $('#aiTurn'),
  empty: $('#aiEmpty'),
  rule: $('#aiRule'),
  phase: $('#aiPhase'),
};

const STAR_POINTS = {
  13: new Set(['3,3', '3,9', '6,6', '9,3', '9,9']),
  15: new Set(['3,3', '3,11', '7,7', '11,3', '11,11']),
};
const KOMMI = 0.5;
let t8Available = true;
const t8Client = createT8Client();

const state = {
  size: 13,
  board: [],
  turn: BLACK,
  human: BLACK,
  history: [],
  last: -1,
  ended: false,
  thinking: false,
  failed: false,
  tryMode: false,
  tryMoves: [],
  startedAt: 0,
  token: 0,
};

function otherColor(color) {
  return color === BLACK ? WHITE : BLACK;
}

function engineName(size = state.size) {
  return size === 15 ? 'F18' : 'T8-trust';
}

function syncEngineLabels() {
  const eng = engineName();
  const label = `${eng} · 浏览器引擎`;
  if (dom.levelHint) dom.levelHint.textContent = label;
  if (dom.lead) dom.lead.textContent = label;
  if (dom.engineName) dom.engineName.textContent = eng;
  if (dom.footerEngine) dom.footerEngine.textContent = label;
}

function tryNextColor() {
  return state.tryMoves.length % 2 === 0 ? state.turn : otherColor(state.turn);
}

function viewBoard() {
  if (!state.tryMode) return state.board;
  const b = state.board.slice();
  for (const move of state.tryMoves) b[move.index] = move.color;
  return b;
}

function makeElement(tag, className, text = '') {
  const el = document.createElement(tag);
  if (className) el.className = className;
  if (text) el.textContent = text;
  return el;
}

function stoneMarkup(color) {
  const stone = document.createElement('span');
  stone.className = `stone stone-${color === BLACK ? 'black' : 'white'}`;
  stone.dataset.color = String(color);
  stone.setAttribute('aria-hidden', 'true');
  return stone;
}

function buildBoard(size) {
  dom.board.style.setProperty('--n', String(size));
  dom.board.closest('.board-shell')?.style.setProperty('--n', String(size));
  dom.coordTop.replaceChildren();
  dom.coordLeft.replaceChildren();
  for (let col = 0; col < size; col += 1) dom.coordTop.append(makeElement('span', '', String.fromCharCode(65 + col)));
  for (let row = 0; row < size; row += 1) dom.coordLeft.append(makeElement('span', '', String(row + 1)));
  const fragment = document.createDocumentFragment();
  for (let i = 0; i < size * size; i += 1) {
    const cell = document.createElement('div');
    cell.className = 'cell';
    cell.dataset.index = String(i);
    fragment.append(cell);
  }
  dom.board.replaceChildren(fragment);
  dom.board.setAttribute('aria-label', `${size} 路 AI 对弈棋盘`);
}

function render() {
  const { size } = state;
  const board = viewBoard();
  const cells = dom.board.children;
  if (cells.length !== size * size) buildBoard(size);
  const trialMap = state.tryMode ? new Map(state.tryMoves.map((m, i) => [m.index, i + 1])) : null;
  const lastIndex = state.tryMode ? (state.tryMoves.length ? state.tryMoves[state.tryMoves.length - 1].index : -1) : state.last;
  for (let index = 0; index < cells.length; index += 1) {
    const cell = cells[index];
    const value = board[index];
    cell.replaceChildren();
    cell.classList.toggle('occupied', value !== EMPTY);
    cell.classList.toggle('is-black', value === BLACK);
    cell.classList.toggle('is-white', value === WHITE);
    const row = Math.floor(index / size);
    const col = index % size;
    cell.classList.toggle('star', Boolean(STAR_POINTS[size]?.has(`${row},${col}`)));
    if (value !== EMPTY) {
      const stone = stoneMarkup(value);
      if (index === lastIndex) stone.classList.add('last');
      cell.append(stone);
      const trialNumber = trialMap?.get(index);
      if (trialNumber) cell.append(makeElement('span', 'try-number', String(trialNumber)));
      cell.setAttribute('aria-label', `${coordinateLabel(index, size)}，${colorName(value)}${trialNumber ? `，试下第${trialNumber}手` : ''}`);
    } else {
      cell.setAttribute('aria-label', `${coordinateLabel(index, size)}，空位`);
    }
  }
  renderInfo();
}

function renderInfo() {
  const eng = engineName();
  const board = viewBoard();
  const turn = state.tryMode ? tryNextColor() : state.turn;
  const analysis = analyzeGroups(board, state.size);
  const result = judgeScores({ black: analysis.black, white: analysis.white }, KOMMI);
  dom.black.textContent = String(analysis.black);
  dom.white.textContent = String(analysis.white);
  dom.turn.textContent = colorName(turn);
  dom.empty.textContent = String(board.filter((v) => v === EMPTY).length);
  dom.rule.textContent = '黑方加贴 0.5 间后，间数少者胜；同数白胜。';
  dom.gameLabel.textContent = `${state.size} 路 · 你执${state.human === BLACK ? '黑' : '白'}`;
  dom.tryBar.hidden = !state.tryMode;
  if (state.tryMode) dom.tryInfo.textContent = `试下 · ${state.tryMoves.length} 手`;
  dom.tryBtn.textContent = state.tryMode ? '退出试下' : '试下';
  dom.tryBtn.setAttribute('aria-pressed', state.tryMode ? 'true' : 'false');
  dom.board.classList.toggle('is-try', state.tryMode);

  let text = '';
  let phase = '';
  let cls = '';
  let resultText = '';
  if (state.tryMode) {
    phase = '试下';
    text = state.tryMoves.length ? `试下 · 已摆 ${state.tryMoves.length} 手` : '点击空格开始试下';
    cls = 'is-human';
  } else if (!t8Available) {
    phase = `${eng} 未连接`;
    text = '浏览器引擎未连接，AI 无法落子';
    cls = 'is-ended';
  } else if (state.failed) {
    phase = `${eng} 请求失败`;
    text = `${eng} 没有返回落点，请重新开局`;
    cls = 'is-ended';
  } else if (state.ended) {
    phase = '终局 · 精确计分';
    text = `${result.winner === BLACK ? '黑胜' : '白胜'} · 黑 ${analysis.black} + 贴 0.5 = ${formatNumber(result.adjustedScores.black)}，白 ${analysis.white}`;
    resultText = `${result.winner === BLACK ? '黑胜' : '白胜'}`;
    cls = 'is-ended';
  } else if (state.thinking) {
    phase = `${eng} 思考中…`;
    text = `${eng} 思考中…`;
    cls = 'is-thinking';
  } else if (state.turn === state.human) {
    phase = '轮到你落子';
    text = '轮到你落子';
    cls = 'is-human';
  } else {
    phase = `${eng} 行棋`;
    text = `${eng} 准备落子…`;
  }
  dom.status.textContent = text;
  dom.statusBox.className = `ai-status-box ${cls}`;
  dom.result.textContent = resultText;
  dom.phase.textContent = phase;
  dom.board.classList.toggle('is-thinking', state.thinking);
  dom.undo.disabled = !t8Available || state.tryMode || !state.history.some((m) => m.color === state.human);
  dom.tryBtn.disabled = state.thinking && !state.tryMode;
  dom.tryUndo.disabled = !state.tryMode || !state.tryMoves.length;
  dom.tryReset.disabled = !state.tryMode || !state.tryMoves.length;
}

function place(index, color) {
  if (index < 0 || state.board[index] !== EMPTY) return false;
  state.board[index] = color;
  state.history.push({ index, color });
  state.last = index;
  state.turn = color === BLACK ? WHITE : BLACK;
  state.failed = false;
  render();
  if (state.board.every((v) => v !== EMPTY)) {
    state.ended = true;
    state.thinking = false;
    render();
  }
  return true;
}

async function aiTurn() {
  if (!t8Available || state.ended || state.turn === state.human || state.thinking) return;
  const token = state.token;
  const board = state.board.slice();
  const turn = state.turn;
  state.thinking = true;
  renderInfo();
  let move = -1;
  try {
    const data = await t8Client.analyze(state.size, board, turn, 60);
    if (token === state.token && data && Number.isInteger(data.move) && board[data.move] === EMPTY) move = data.move;
  } catch (error) {
    // T8 only: no Alpha-Beta fallback
  }
  if (token !== state.token) return;
  state.thinking = false;
  if (move < 0) {
    state.failed = true;
    renderInfo();
    return;
  }
  place(move, turn);
}

function scheduleAi(delay = 260) {
  if (!t8Available || state.ended || state.failed || state.thinking || state.turn === state.human) return;
  const token = state.token;
  window.setTimeout(() => {
    if (token !== state.token || !t8Available || state.ended || state.failed || state.thinking || state.turn === state.human) return;
    aiTurn();
  }, delay);
}

function newGame() {
  state.token += 1;
  state.thinking = false;
  state.failed = false;
  state.human = dom.side.value === 'white' ? WHITE : BLACK;
  const size = Number(dom.size.value) || 13;
  const demo = createGame(size, { komi: KOMMI });
  demo.phase = 'playing';
  demo.turn = BLACK;
  state.size = size;
  state.board = demo.board.slice();
  state.turn = BLACK;
  state.history = [];
  state.last = -1;
  state.ended = false;
  state.tryMode = false;
  state.tryMoves = [];
  state.startedAt = Date.now();
  syncEngineLabels();
  dom.result.textContent = '';
  buildBoard(size);
  render();
  if (t8Available && state.turn !== state.human) scheduleAi(320);
}

function undoTurn() {
  if (state.tryMode) return;
  if (!state.history.some((m) => m.color === state.human)) return;
  if (state.thinking) { state.token += 1; state.thinking = false; }
  state.token += 1;
  state.ended = false;
  state.failed = false;
  while (state.history.length) {
    const move = state.history.pop();
    state.board[move.index] = EMPTY;
    state.turn = move.color;
    state.last = state.history.length ? state.history[state.history.length - 1].index : -1;
    if (move.color === state.human) break;
  }
  render();
  if (t8Available && !state.ended && state.turn !== state.human) scheduleAi(180);
}

function saveRecord() {
  const analysis = analyzeGroups(state.board, state.size);
  const result = state.ended ? { ...judgeScores({ black: analysis.black, white: analysis.white }, KOMMI), reason: 'board-full' } : null;
  const stateRec = {
    size: state.size, komi: KOMMI, board: state.board.slice(),
    phase: state.ended ? 'ended' : 'playing', turn: state.turn,
    history: state.history.map((m, i) => ({ index: m.index, color: m.color, moveNumber: i + 1 })),
    lastMove: state.last >= 0 ? state.last : null,
    result, startedAt: state.startedAt, layoutId: null,
  };
  const humanLabel = state.human === BLACK ? '黑' : '白';
  const id = (crypto.randomUUID && crypto.randomUUID()) || `local-${Date.now()}`;
  const game = {
    id, kind: 'local', title: `${state.size} 路 · AI 对弈 · 你执${humanLabel}`,
    size: state.size, komi: KOMMI, phase: stateRec.phase, moves: state.history.length,
    winner: result?.winner ?? null, reason: state.ended ? 'board-full' : null,
    roomCode: null, createdAt: state.startedAt, updatedAt: Date.now(),
    ai: engineName(), humanColor: state.human, aiColor: otherColor(state.human),
    state: stateRec,
  };
  const doc = { format: 'guqi-records-v1', scope: 'single', exportedAt: new Date().toISOString(), games: [game] };
  const blob = new Blob([JSON.stringify(doc, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `guqi-ai-${state.size}-${new Date().toISOString().slice(0, 10)}.json`;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function toggleTry() {
  if (!state.tryMode && state.thinking) return;
  if (state.tryMode) {
    state.tryMode = false;
    state.tryMoves = [];
    render();
    if (t8Available && !state.ended && state.turn !== state.human) scheduleAi(180);
  } else {
    state.tryMode = true;
    state.tryMoves = [];
    render();
  }
}

function tryUndo() {
  if (!state.tryMode || !state.tryMoves.length) return;
  state.tryMoves.pop();
  render();
}

function tryReset() {
  if (!state.tryMode) return;
  state.tryMoves = [];
  render();
}

function handleBoardClick(event) {
  const cell = event.target.closest('.cell');
  if (!cell) return;
  const index = Number(cell.dataset.index);
  if (!Number.isInteger(index)) return;
  if (state.tryMode) {
    if (state.thinking) return;
    if (viewBoard()[index] !== EMPTY) return;
    state.tryMoves.push({ index, color: tryNextColor() });
    render();
    return;
  }
  if (!t8Available || state.ended || state.failed || state.thinking || state.turn !== state.human) return;
  if (state.board[index] !== EMPTY) return;
  if (!place(index, state.turn)) return;
  if (!state.ended) scheduleAi(180);
}

dom.newGame.addEventListener('click', newGame);
dom.undo.addEventListener('click', undoTurn);
dom.tryBtn.addEventListener('click', toggleTry);
dom.save.addEventListener('click', saveRecord);
dom.tryUndo.addEventListener('click', tryUndo);
dom.tryReset.addEventListener('click', tryReset);
dom.board.addEventListener('click', handleBoardClick);
dom.size.addEventListener('change', newGame);
dom.side.addEventListener('change', newGame);

newGame();
