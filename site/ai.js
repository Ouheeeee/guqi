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

const $ = (selector) => document.querySelector(selector);
const dom = {
  board: $('#aiBoard'),
  coordTop: $('#aiCoordTop'),
  coordLeft: $('#aiCoordLeft'),
  size: $('#aiSize'),
  side: $('#aiSide'),
  levelHint: $('#aiLevelHint'),
  newGame: $('#aiNew'),
  undo: $('#aiUndo'),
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
let t8Available = false;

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
  token: 0,
};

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
  const { size, board } = state;
  const cells = dom.board.children;
  if (cells.length !== size * size) buildBoard(size);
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
      if (index === state.last) stone.classList.add('last');
      cell.append(stone);
      cell.setAttribute('aria-label', `${coordinateLabel(index, size)}，${colorName(value)}`);
    } else {
      cell.setAttribute('aria-label', `${coordinateLabel(index, size)}，空位`);
    }
  }
  renderInfo();
}

function renderInfo() {
  const analysis = analyzeGroups(state.board, state.size);
  const result = judgeScores({ black: analysis.black, white: analysis.white }, KOMMI);
  dom.black.textContent = String(analysis.black);
  dom.white.textContent = String(analysis.white);
  dom.turn.textContent = colorName(state.turn);
  dom.empty.textContent = String(state.board.filter((v) => v === EMPTY).length);
  dom.rule.textContent = '黑方加贴 0.5 间后，间数少者胜；同数白胜。';
  dom.gameLabel.textContent = `${state.size} 路 · 你执${state.human === BLACK ? '黑' : '白'}`;

  let text = '';
  let phase = '';
  let cls = '';
  let resultText = '';
  if (!t8Available) {
    phase = 'T8 未连接';
    text = 'T8 本地桥接未连接，AI 无法落子';
    cls = 'is-ended';
  } else if (state.failed) {
    phase = 'T8 请求失败';
    text = 'T8 没有返回落点，请重新开局';
    cls = 'is-ended';
  } else if (state.ended) {
    phase = '终局 · 精确计分';
    text = `${result.winner === BLACK ? '黑胜' : '白胜'} · 黑 ${analysis.black} + 贴 0.5 = ${formatNumber(result.adjustedScores.black)}，白 ${analysis.white}`;
    resultText = `${result.winner === BLACK ? '黑胜' : '白胜'}`;
    cls = 'is-ended';
  } else if (state.thinking) {
    phase = 'T8 思考中…';
    text = 'T8-trust 思考中…';
    cls = 'is-thinking';
  } else if (state.turn === state.human) {
    phase = '轮到你落子';
    text = '轮到你落子';
    cls = 'is-human';
  } else {
    phase = 'T8 行棋';
    text = 'T8 准备落子…';
  }
  dom.status.textContent = text;
  dom.statusBox.className = `ai-status-box ${cls}`;
  dom.result.textContent = resultText;
  dom.phase.textContent = phase;
  dom.board.classList.toggle('is-thinking', state.thinking);
  dom.undo.disabled = state.thinking || !state.history.length || !t8Available;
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
    const res = await fetch('/api/t8/move', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ size: state.size, board, turn, ms: 60 }),
    });
    const data = await res.json();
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
  dom.result.textContent = '';
  buildBoard(size);
  render();
  if (t8Available && state.turn !== state.human) scheduleAi(320);
}

function undoTurn() {
  if (state.thinking || !state.history.length) return;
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

function handleBoardClick(event) {
  if (!t8Available || state.ended || state.failed || state.thinking || state.turn !== state.human) return;
  const cell = event.target.closest('.cell');
  if (!cell) return;
  const index = Number(cell.dataset.index);
  if (!Number.isInteger(index) || state.board[index] !== EMPTY) return;
  if (!place(index, state.turn)) return;
  if (!state.ended) scheduleAi(180);
}

dom.newGame.addEventListener('click', newGame);
dom.undo.addEventListener('click', undoTurn);
dom.board.addEventListener('click', handleBoardClick);
dom.size.addEventListener('change', newGame);
dom.side.addEventListener('change', newGame);

fetch('/api/t8/health', { cache: 'no-store' })
  .then((r) => { if (!r.ok) throw new Error('no t8'); return r.json(); })
  .then(() => {
    t8Available = true;
    dom.levelHint.textContent = 'T8-trust 本地桥接已连接；每手 60ms。';
    newGame();
  })
  .catch(() => {
    t8Available = false;
    dom.levelHint.textContent = 'T8 本地桥接未连接。请先启动 scripts/t8-server.py --port 4194，再刷新。';
    newGame();
  });

newGame();
