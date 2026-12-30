const canvas = document.getElementById('gameCanvas');
const ctx = canvas.getContext('2d');
const scoreEl = document.getElementById('score');
const bestScoreEl = document.getElementById('bestScore');
const restartBtn = document.getElementById('restartBtn');
const pauseBtn = document.getElementById('pauseBtn');
const wrapAroundCheckbox = document.getElementById('wrapAroundCheckbox');
const speedButtons = Array.from(document.querySelectorAll('.speed-btn'));
const stageOverlay = document.getElementById('stageOverlay');
const overlayTitle = document.getElementById('overlayTitle');
const overlaySub = document.getElementById('overlaySub');
const overlayAction = document.getElementById('overlayAction');
const themeToggle = document.getElementById('themeToggle');
const soundToggle = document.getElementById('soundToggle');

const GRID_COUNT = 20;
const BASE_SIZE = 440;
const CELL = BASE_SIZE / GRID_COUNT;

let stepMs = 120;
let snake = [];
let direction = { x: 1, y: 0 };
let inputQueue = [];
let food = { x: 14, y: 10 };
let score = 0;
let state = 'ready'; // ready | playing | paused | over
let particles = [];
let lastStepTime = 0;
let rafId = null;
let soundEnabled = true;
let audioCtx = null;

/* ===========================
   深浅色主题同步（与主页共享 theme）
   =========================== */
const root = document.documentElement;
function syncThemeLabel() {
  const isLight = root.dataset.theme === 'light';
  themeToggle.textContent = isLight ? '深色模式' : '浅色模式';
}
syncThemeLabel();

themeToggle.addEventListener('click', () => {
  const isLight = root.dataset.theme !== 'light';
  if (isLight) {
    root.dataset.theme = 'light';
  } else {
    delete root.dataset.theme;
  }
  syncThemeLabel();
  try {
    localStorage.setItem('theme', isLight ? 'light' : 'dark');
  } catch {
    // 忽略存储限制
  }
  draw(performance.now());
});

/* ===========================
   轻盈 Web Audio 合成音效
   =========================== */
function playTone(freq, duration = 0.06, type = 'triangle', gain = 0.05) {
  if (!soundEnabled) return;
  try {
    if (!audioCtx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      audioCtx = new AC();
    }
    if (audioCtx.state === 'suspended') audioCtx.resume();
    const osc = audioCtx.createOscillator();
    const g = audioCtx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, audioCtx.currentTime);
    g.gain.setValueAtTime(gain, audioCtx.currentTime);
    g.gain.exponentialRampToValueAtTime(0.0001, audioCtx.currentTime + duration);
    osc.connect(g);
    g.connect(audioCtx.destination);
    osc.start();
    osc.stop(audioCtx.currentTime + duration);
  } catch {
    // 忽略音频上下文限制
  }
}

soundToggle.addEventListener('click', () => {
  soundEnabled = !soundEnabled;
  soundToggle.setAttribute('aria-pressed', String(soundEnabled));
  soundToggle.textContent = soundEnabled ? '音效：开' : '音效：关';
});

/* ===========================
   HiDPI 画布适配
   =========================== */
function setupHiDPI() {
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  canvas.width = BASE_SIZE * dpr;
  canvas.height = BASE_SIZE * dpr;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
}
setupHiDPI();
window.addEventListener('resize', () => {
  setupHiDPI();
  draw(performance.now());
});

/* ===========================
   最高分持久化（区分标准 / 穿墙）
   =========================== */
function bestKey() {
  return wrapAroundCheckbox.checked ? 'snake_best_wrap' : 'snake_best_classic';
}

function getBestScore() {
  try {
    return Number(localStorage.getItem(bestKey()) || '0') || 0;
  } catch {
    return 0;
  }
}

function saveBestScore(val) {
  try {
    localStorage.setItem(bestKey(), String(val));
  } catch {
    // 忽略存储限制
  }
}

function syncBestDisplay() {
  bestScoreEl.textContent = String(getBestScore());
}

/* ===========================
   核心游戏逻辑
   =========================== */
function randomTile() {
  return Math.floor(Math.random() * GRID_COUNT);
}

function spawnFood() {
  const free = [];
  const occupied = new Set(snake.map(p => `${p.x},${p.y}`));
  for (let y = 0; y < GRID_COUNT; y++) {
    for (let x = 0; x < GRID_COUNT; x++) {
      if (!occupied.has(`${x},${y}`)) free.push({ x, y });
    }
  }
  if (free.length === 0) {
    finishGame(true);
    return;
  }
  food = free[Math.floor(Math.random() * free.length)];
}

function burstParticles(gx, gy) {
  const cx = gx * CELL + CELL / 2;
  const cy = gy * CELL + CELL / 2;
  for (let i = 0; i < 10; i++) {
    const angle = (Math.PI * 2 * i) / 10 + Math.random() * 0.35;
    const speed = 1.2 + Math.random() * 2.2;
    particles.push({
      x: cx,
      y: cy,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed,
      life: 1
    });
  }
}

function showOverlay(title, sub, actionLabel) {
  overlayTitle.textContent = title;
  overlaySub.textContent = sub;
  overlayAction.textContent = actionLabel;
  stageOverlay.hidden = false;
}

function hideOverlay() {
  stageOverlay.hidden = true;
}

function resetGame() {
  snake = [
    { x: 10, y: 10 },
    { x: 9, y: 10 },
    { x: 8, y: 10 }
  ];
  direction = { x: 1, y: 0 };
  inputQueue = [];
  particles = [];
  score = 0;
  state = 'ready';
  scoreEl.textContent = '0';
  syncBestDisplay();
  pauseBtn.disabled = true;
  pauseBtn.textContent = '暂停';
  spawnFood();
  showOverlay('准备开始', '按 Enter / 方向键开始，P 暂停', '开始游戏');
  draw(performance.now());
}

function startGame() {
  if (state === 'playing') return;
  if (state === 'over') {
    resetGame();
  }
  state = 'playing';
  lastStepTime = performance.now();
  pauseBtn.disabled = false;
  pauseBtn.textContent = '暂停';
  hideOverlay();
  playTone(520, 0.05);
  ensureLoop();
}

function togglePause() {
  if (state === 'playing') {
    state = 'paused';
    pauseBtn.textContent = '继续';
    showOverlay('已暂停', '按 P 或空格继续游戏', '继续游戏');
  } else if (state === 'paused') {
    state = 'playing';
    lastStepTime = performance.now();
    pauseBtn.textContent = '暂停';
    hideOverlay();
    ensureLoop();
  }
}

function finishGame(won = false) {
  state = 'over';
  pauseBtn.disabled = true;
  pauseBtn.textContent = '暂停';
  const prevBest = getBestScore();
  if (score > prevBest) {
    saveBestScore(score);
    syncBestDisplay();
  }
  playTone(won ? 740 : 180, won ? 0.16 : 0.18, 'sawtooth', 0.045);
  showOverlay(
    won ? '满分通关' : '游戏结束',
    `本局得分 ${score} · 最高记录 ${getBestScore()}`,
    '再来一局'
  );
}

function enqueueDirection(nx, ny) {
  if (state === 'ready') {
    if (nx !== -direction.x || ny !== -direction.y) {
      inputQueue = [{ x: nx, y: ny }];
    }
    startGame();
    return;
  }
  if (state !== 'playing') return;

  const ref = inputQueue.length > 0 ? inputQueue[inputQueue.length - 1] : direction;
  if (ref.x === nx && ref.y === ny) return;
  if (ref.x === -nx && ref.y === -ny) return;
  if (inputQueue.length < 2) {
    inputQueue.push({ x: nx, y: ny });
  }
}

function step() {
  if (inputQueue.length > 0) {
    direction = inputQueue.shift();
  }

  let nextX = snake[0].x + direction.x;
  let nextY = snake[0].y + direction.y;
  const wrap = wrapAroundCheckbox.checked;

  if (wrap) {
    nextX = (nextX + GRID_COUNT) % GRID_COUNT;
    nextY = (nextY + GRID_COUNT) % GRID_COUNT;
  } else if (nextX < 0 || nextX >= GRID_COUNT || nextY < 0 || nextY >= GRID_COUNT) {
    finishGame(false);
    return;
  }

  const willEat = nextX === food.x && nextY === food.y;
  // 若本步未吃到食物，蛇尾会移走，允许安全追尾
  const bodyToCheck = willEat ? snake : snake.slice(0, -1);
  if (bodyToCheck.some(seg => seg.x === nextX && seg.y === nextY)) {
    finishGame(false);
    return;
  }

  snake.unshift({ x: nextX, y: nextY });

  if (willEat) {
    score += 1;
    scoreEl.textContent = String(score);
    if (score > getBestScore()) {
      saveBestScore(score);
      syncBestDisplay();
    }
    burstParticles(food.x, food.y);
    playTone(580 + Math.min(score * 8, 280), 0.06, 'triangle', 0.055);
    spawnFood();
  } else {
    snake.pop();
  }
}

function getPalette() {
  const isLight = root.dataset.theme === 'light';
  return isLight
    ? {
        board: '#f1f1f3',
        grid: 'rgba(17, 17, 19, 0.06)',
        accent: '#c84b11',
        headEye: '#ffffff',
        bodyStart: [28, 28, 32],
        bodyEnd: [130, 130, 140]
      }
    : {
        board: '#0f0f11',
        grid: 'rgba(255, 255, 255, 0.045)',
        accent: '#f07d3a',
        headEye: '#0b0b0c',
        bodyStart: [244, 244, 245],
        bodyEnd: [108, 108, 118]
      };
}

function drawRoundedRect(x, y, w, h, r) {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
  ctx.fill();
}

function draw(now) {
  const p = getPalette();

  // 背景与极细网格
  ctx.fillStyle = p.board;
  ctx.fillRect(0, 0, BASE_SIZE, BASE_SIZE);

  ctx.strokeStyle = p.grid;
  ctx.lineWidth = 1;
  ctx.beginPath();
  for (let i = 1; i < GRID_COUNT; i++) {
    const pos = i * CELL + 0.5;
    ctx.moveTo(pos, 0);
    ctx.lineTo(pos, BASE_SIZE);
    ctx.moveTo(0, pos);
    ctx.lineTo(BASE_SIZE, pos);
  }
  ctx.stroke();

  // 脉冲暖橙食物
  const pulse = 0.5 + 0.5 * Math.sin(now / 220);
  const fx = food.x * CELL + CELL / 2;
  const fy = food.y * CELL + CELL / 2;

  ctx.save();
  ctx.fillStyle = p.accent;
  ctx.globalAlpha = 0.16 + pulse * 0.12;
  ctx.beginPath();
  ctx.arc(fx, fy, CELL * (0.44 + pulse * 0.09), 0, Math.PI * 2);
  ctx.fill();
  ctx.globalAlpha = 1;
  ctx.translate(fx, fy);
  ctx.rotate(Math.PI / 4);
  const size = CELL * 0.46;
  ctx.fillRect(-size / 2, -size / 2, size, size);
  ctx.restore();

  // 蛇身（尾到头渲染，带黑白灰渐变 + 暖橙蛇头）
  const len = snake.length;
  for (let i = len - 1; i >= 0; i--) {
    const seg = snake[i];
    const pad = i === 0 ? 1.5 : 2.5;
    const x = seg.x * CELL + pad;
    const y = seg.y * CELL + pad;
    const s = CELL - pad * 2;

    if (i === 0) {
      ctx.fillStyle = p.accent;
      drawRoundedRect(x, y, s, s, 5);

      // 朝向移动方向的极简双目
      ctx.fillStyle = p.headEye;
      const eyeOffset = s * 0.22;
      const cx = seg.x * CELL + CELL / 2;
      const cy = seg.y * CELL + CELL / 2;
      const ex1 = cx + direction.x * 4 - direction.y * eyeOffset;
      const ey1 = cy + direction.y * 4 + direction.x * eyeOffset;
      const ex2 = cx + direction.x * 4 + direction.y * eyeOffset;
      const ey2 = cy + direction.y * 4 - direction.x * eyeOffset;
      ctx.beginPath();
      ctx.arc(ex1, ey1, 2, 0, Math.PI * 2);
      ctx.arc(ex2, ey2, 2, 0, Math.PI * 2);
      ctx.fill();
    } else {
      const t = len > 2 ? (i - 1) / (len - 2) : 0;
      const r = Math.round(p.bodyStart[0] + (p.bodyEnd[0] - p.bodyStart[0]) * t);
      const g = Math.round(p.bodyStart[1] + (p.bodyEnd[1] - p.bodyStart[1]) * t);
      const b = Math.round(p.bodyStart[2] + (p.bodyEnd[2] - p.bodyStart[2]) * t);
      ctx.fillStyle = `rgb(${r}, ${g}, ${b})`;
      drawRoundedRect(x, y, s, s, 4);
    }
  }

  // 吃食物粒子微光
  if (particles.length > 0) {
    for (let i = particles.length - 1; i >= 0; i--) {
      const pt = particles[i];
      pt.x += pt.vx;
      pt.y += pt.vy;
      pt.life -= 0.055;
      if (pt.life <= 0) {
        particles.splice(i, 1);
        continue;
      }
      ctx.fillStyle = p.accent;
      ctx.globalAlpha = pt.life;
      ctx.fillRect(pt.x - 2, pt.y - 2, 4, 4);
    }
    ctx.globalAlpha = 1;
  }
}

function loop(now) {
  if (state === 'playing' && now - lastStepTime >= stepMs) {
    lastStepTime = now;
    step();
  }
  draw(now);
  if (state === 'playing' || particles.length > 0) {
    rafId = requestAnimationFrame(loop);
  } else {
    rafId = null;
  }
}

function ensureLoop() {
  if (!rafId) {
    rafId = requestAnimationFrame(loop);
  }
}

/* ===========================
   键盘、触控与控件事件
   =========================== */
window.addEventListener('keydown', event => {
  const key = event.key.toLowerCase();
  if (['arrowup', 'arrowdown', 'arrowleft', 'arrowright', ' '].includes(key)) {
    event.preventDefault();
  }

  if (key === 'enter') {
    if (state === 'ready' || state === 'over') {
      startGame();
    } else if (state === 'paused') {
      togglePause();
    }
    return;
  }

  if (key === 'p' || key === ' ') {
    if (state === 'ready') startGame();
    else togglePause();
    return;
  }

  if (key === 'arrowup' || key === 'w') enqueueDirection(0, -1);
  else if (key === 'arrowdown' || key === 's') enqueueDirection(0, 1);
  else if (key === 'arrowleft' || key === 'a') enqueueDirection(-1, 0);
  else if (key === 'arrowright' || key === 'd') enqueueDirection(1, 0);
});

// 画布手势滑动（移动端）
let touchStart = null;
canvas.addEventListener('pointerdown', event => {
  touchStart = { x: event.clientX, y: event.clientY };
});
canvas.addEventListener('pointerup', event => {
  if (!touchStart) return;
  const dx = event.clientX - touchStart.x;
  const dy = event.clientY - touchStart.y;
  touchStart = null;
  if (Math.hypot(dx, dy) < 22) return;
  if (Math.abs(dx) > Math.abs(dy)) {
    enqueueDirection(dx > 0 ? 1 : -1, 0);
  } else {
    enqueueDirection(0, dy > 0 ? 1 : -1);
  }
});

// 移动端虚拟十字键
const dirMap = { up: [0, -1], down: [0, 1], left: [-1, 0], right: [1, 0] };
document.querySelectorAll('.pad-btn').forEach(btn => {
  btn.addEventListener('click', () => {
    const vec = dirMap[btn.dataset.dir];
    if (vec) enqueueDirection(vec[0], vec[1]);
  });
});

overlayAction.addEventListener('click', () => {
  if (state === 'paused') togglePause();
  else startGame();
});

pauseBtn.addEventListener('click', togglePause);
restartBtn.addEventListener('click', resetGame);

wrapAroundCheckbox.addEventListener('change', () => {
  syncBestDisplay();
});

speedButtons.forEach(btn => {
  btn.addEventListener('click', () => {
    stepMs = Number(btn.dataset.speed) || 120;
    speedButtons.forEach(b => b.setAttribute('aria-pressed', String(b === btn)));
  });
});

// 按钮 3D 方向倾斜微动效（与主页统一）
if (window.matchMedia('(hover: hover) and (prefers-reduced-motion: no-preference)').matches) {
  let activeBtn = null;
  const clear = el => {
    if (!el) return;
    el.classList.remove('is-tilting');
    el.style.removeProperty('--rx');
    el.style.removeProperty('--ry');
  };
  document.addEventListener('pointermove', e => {
    const btn = e.target instanceof Element ? e.target.closest('.ctrl-btn:not(:disabled)') : null;
    if (activeBtn && activeBtn !== btn) clear(activeBtn);
    activeBtn = btn;
    if (!btn) return;
    const r = btn.getBoundingClientRect();
    const px = Math.min(1, Math.max(0, (e.clientX - r.left) / r.width));
    const py = Math.min(1, Math.max(0, (e.clientY - r.top) / r.height));
    btn.classList.add('is-tilting');
    btn.style.setProperty('--rx', `${((0.5 - py) * 10).toFixed(2)}deg`);
    btn.style.setProperty('--ry', `${((px - 0.5) * 10).toFixed(2)}deg`);
  });
  document.addEventListener('pointerleave', () => { clear(activeBtn); activeBtn = null; });
}

resetGame();
