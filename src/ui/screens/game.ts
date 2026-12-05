import { getLevel, nextLevelId, worldIndexOf, ALL_LEVELS } from '../../levels.ts';
import { WORLD_TEXT, errorCells, hintFor, isSolved, puzOf, visibleCount, type Errs, type Hint, type Puz } from '../../logic.ts';
import { towerSvg, wallSvg } from '../art.ts';
import { iconBack, iconGear, iconHelp, iconHint, iconReset, iconUndo } from '../icons.ts';
import { openHelpSheet, openSettingsSheet } from '../sheets.ts';
import { sfx } from '../sfx.ts';
import type { Deps } from '../types.ts';


/** 画面の見出し用: 全ステージを通した番号（1 始まり） */
const stageNo = (id: string): number => ALL_LEVELS.findIndex((l) => l.id === id) + 1;
const stars = (n: number): string => [0, 1, 2].map((i) => `<span class="star${i < n ? ' on' : ''}">★</span>`).join('');
const reduced = (): boolean => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

const MAX_T = 72; // 1 マスの最大（px）
const MIN_T = 30; // 1 マスの最小
const SVGNS = 'http://www.w3.org/2000/svg';
const TAP_PX = 30; // 触っている あいだに これ以上 動いたら タップでは ない（指の ぶれは ゆるす）
const DEAD = 0.06; // マスの さかい線の 両がわ（マスの 辺の 6%）は 不感帯。どちらの マスか あいまいな タップは えらばない

interface Snap {
  v: Int8Array;
  m: Uint16Array;
}

export function renderGame(root: HTMLElement, levelId: string, deps: Deps): () => void {
  const def = getLevel(levelId);
  if (!def) {
    deps.go({ screen: 'home' });
    return () => {};
  }
  const level = def;
  const n = level.n;
  const N = n * n;
  const wi = worldIndexOf(level.id);
  const li = Number(level.id.split('-')[1]) - 1;
  const next = nextLevelId(level.id);
  const noMotion = reduced();
  const p: Puz = puzOf(level);

  // ---- 状態 ----
  let val = new Int8Array(N);
  let memo = new Uint16Array(N);
  for (let i = 0; i < N; i++) if (p.given[i]) val[i] = p.given[i]!;
  let sel = -1;
  let memoMode = false;
  let undoStack: Snap[] = [];
  let stash: { cur: Snap; undo: Snap[] } | null = null;
  let cleared = false;
  let disposed = false;
  let hintsUsed = 0;
  let curHint: Hint | null = null;
  let hintTimer = 0;
  let noteTimer = 0;
  let overlayTimer = 0;
  let t = 40; // マスの 1 辺
  let ct = 22; // 見える数の 帯の 厚さ
  let errs: Errs = { cells: new Set(), clues: new Set() };
  const timers = new Set<number>();
  const later = (fn: () => void, ms: number): void => {
    const id = window.setTimeout(() => {
      timers.delete(id);
      if (!disposed) fn();
    }, ms);
    timers.add(id);
  };

  // ---- DOM ----
  const nums = Array.from({ length: n }, (_, k) => k + 1);
  root.innerHTML = `
    <div class="app game-screen">
      <header class="header">
        <div class="header-row">
          <div class="header-left"><button class="icon-btn back-btn" type="button" aria-label="戻る">${iconBack()}</button></div>
          <h1 class="title">ステージ ${stageNo(level.id)}</h1>
          <div class="header-actions">
            <button class="icon-btn help-btn" type="button" aria-label="遊びかた">${iconHelp()}</button>
            <button class="icon-btn settings-btn" type="button" aria-label="設定">${iconGear()}</button>
          </div>
        </div>
        <div class="status-bar">
          <span class="stat"><span class="stat-label">${level.n}×${level.n}</span><span class="stat-num world-n">${WORLD_TEXT[wi]!.name}</span></span>
        </div>
      </header>
      <div class="board-wrap"><div class="stage"><svg class="board" xmlns="${SVGNS}" role="img" aria-label="盤。マスをタップして選び、下の数字で高さをいれる"></svg></div></div>
      <p class="msg" aria-live="polite"></p>
      <p class="sr-only" aria-live="polite"></p>
      <footer class="footer tools">
        <button class="mode-btn" type="button" aria-pressed="false" aria-label="メモ（候補を小さく書く）"><span class="mode-ico"></span><span class="mode-txt">メモ</span></button>
        <button class="tool undo-btn" type="button" aria-label="一つ戻す" disabled>${iconUndo()}</button>
        <button class="tool retry-btn" type="button" aria-label="やり直し">${iconReset()}</button>
        <button class="tool hint-btn" type="button" aria-label="ヒント">${iconHint()}</button>
      </footer>
      <div class="pad" role="group" aria-label="高さ">
        ${nums.map((v) => `<button class="pad-btn" type="button" data-v="${v}" aria-label="高さ ${v}"><span class="pad-n">${v}</span><i class="pad-bar" style="height:${3 + Math.round((9 * (v - 1)) / Math.max(1, n - 1))}px"></i></button>`).join('')}
        <button class="pad-btn pad-del" type="button" aria-label="消す"><span class="pad-n">消</span></button>
      </div>
      <div class="overlay game-message" hidden>
        <div class="sheet message-card">
          <p class="message-title">全部たてた！</p>
          <p class="message-stars"></p>
          <p class="message-sub"></p>
          <div class="message-buttons">
            <button class="sheet-btn next-btn" type="button">次へ</button>
            <button class="sheet-btn quiet again-btn" type="button">もう一度</button>
            <button class="sheet-btn quiet select-btn" type="button">ステージへ</button>
          </div>
        </div>
      </div>
    </div>`;
  const q = <T extends HTMLElement>(sel2: string): T => root.querySelector<T>(sel2)!;
  const wrap = q('.board-wrap');
  const stage = q('.stage');
  const board = root.querySelector<SVGSVGElement>('.board')!;
  const msgEl = q('.msg');
  const srEl = q('.sr-only');
  const undoBtn = q<HTMLButtonElement>('.undo-btn');
  const modeBtn = q<HTMLButtonElement>('.mode-btn');
  const padBtns = Array.from(root.querySelectorAll<HTMLButtonElement>('.pad-btn[data-v]'));
  if (!next) q('.next-btn').setAttribute('hidden', '');

  const mk = (tag: string, attrs: Record<string, string | number>, parent?: Element): SVGElement => {
    const e = document.createElementNS(SVGNS, tag);
    for (const [a, v] of Object.entries(attrs)) e.setAttribute(a, String(v));
    parent?.appendChild(e);
    return e;
  };
  // レイヤー: 床 → 強調 → タワー → メモ → 見える数 → まちがい → ヒント → えらんだ マス
  const gBg = mk('g', { class: 'l-bg' }, board);
  const gHi = mk('g', { class: 'l-hi', 'pointer-events': 'none' }, board);
  const gPc = mk('g', { class: 'l-pc', 'pointer-events': 'none' }, board);
  const gIneq = mk('g', { class: 'l-ineq', 'pointer-events': 'none' }, board);
  const gMemo = mk('g', { class: 'l-memo', 'pointer-events': 'none' }, board);
  const gClue = mk('g', { class: 'l-clue', 'pointer-events': 'none' }, board);
  const gErr = mk('g', { class: 'l-err', 'pointer-events': 'none' }, board);
  const gHint = mk('g', { class: 'l-hint', 'pointer-events': 'none' }, board);
  const gSel = mk('g', { class: 'l-sel', 'pointer-events': 'none' }, board);
  const px = (i: number): number => ct + (i % n) * t;
  const py = (i: number): number => ct + Math.floor(i / n) * t;
  const rad = (): number => Math.max(4, t * 0.14);

  // ---- 見える数の 帯 ----
  /** cl の 添字 → 帯の 中心と 向き */
  const clueBox = (k: number): { x: number; y: number; w: number; h: number } => {
    const side = Math.floor(k / n);
    const i = k % n;
    if (side === 0) return { x: ct + i * t, y: 0, w: t, h: ct };
    if (side === 1) return { x: ct + i * t, y: ct + n * t, w: t, h: ct };
    if (side === 2) return { x: 0, y: ct + i * t, w: ct, h: t };
    return { x: ct + n * t, y: ct + i * t, w: ct, h: t };
  };
  /** 見える数が 満たされた（その 行・列が うまって、数が あっている） */
  const clueOk = (k: number): boolean => {
    const side = Math.floor(k / n);
    const i = k % n;
    const cells = side < 2 ? Array.from({ length: n }, (_, r) => r * n + i) : Array.from({ length: n }, (_, c) => i * n + c);
    const ord = side === 0 || side === 2 ? cells : cells.slice().reverse();
    if (ord.some((c) => !p.wall[c] && !val[c])) return false;
    return visibleCount(ord.map((c) => val[c]!)) === p.cl[k];
  };
  const drawClues = (): void => {
    gClue.replaceChildren();
    const fs = Math.max(13, Math.min(18, ct * 0.74));
    for (let k = 0; k < 4 * n; k++) {
      const c = p.cl[k]!;
      const b = clueBox(k);
      if (c <= 0) continue;
      const bad = errs.clues.has(k);
      const ok = !bad && clueOk(k);
      const ww = Math.min(b.w, b.h) - 3;
      const g = mk('g', { 'data-role': bad ? 'clue-err' : ok ? 'clue-ok' : 'clue', 'data-k': k }, gClue);
      mk('rect', { x: b.x + b.w / 2 - ww / 2, y: b.y + b.h / 2 - ww / 2, width: ww, height: ww, rx: Math.max(5, ww * 0.28), fill: bad ? '#ffe3e3' : ok ? '#e2f5e8' : '#ffffff', stroke: bad ? '#d12f3a' : ok ? '#4caf74' : '#b9a9d6', 'stroke-width': bad ? 2.4 : 1.8 }, g);
      const tx = mk('text', { x: b.x + b.w / 2, y: b.y + b.h / 2 + fs * 0.36, 'text-anchor': 'middle', 'font-size': fs, 'font-weight': 800, fill: bad ? '#c0262f' : ok ? '#2e8a55' : '#735056', 'font-family': 'system-ui,sans-serif' }, g);
      tx.textContent = String(c);
    }
  };

  // ---- マスの 絵 ----
  interface CellEl {
    g: SVGGElement;
    key: string;
  }
  const cells: CellEl[] = [];
  const artOf = (i: number): string => {
    if (p.wall[i]) return wallSvg('tw-art');
    const v = val[i]!;
    return v ? towerSvg(v, n, 'tw-art') : '';
  };
  const paintCell = (i: number, pop: boolean): void => {
    const key = p.wall[i] ? 'w' : String(val[i]);
    let c = cells[i];
    if (!c) {
      const g = mk('g', { class: 'cl', 'data-cell': i }, gPc) as SVGGElement;
      c = { g, key: '?' };
      cells[i] = c;
    }
    c.g.style.transform = `translate(${px(i)}px, ${py(i)}px)`;
    if (c.key !== key) {
      c.key = key;
      const a = artOf(i);
      c.g.innerHTML = a ? `<g class="cl-in${pop && !noMotion ? ' pop' : ''}">${a.replace('<svg ', `<svg width="${t - 2}" height="${t - 2}" x="1" y="1" `)}</g>` : '';
    }
  };
  const drawFloor = (): void => {
    gBg.replaceChildren();
    mk('rect', { x: ct - 1, y: ct - 1, width: n * t + 2, height: n * t + 2, rx: Math.max(5, t * 0.16), fill: '#e8dcc0' }, gBg);
    for (let i = 0; i < N; i++) {
      const r = Math.floor(i / n);
      const c = i % n;
      const given = p.given[i]! > 0;
      mk('rect', { x: px(i) + 1, y: py(i) + 1, width: t - 2, height: t - 2, rx: rad(), fill: p.wall[i] ? '#d9d0bd' : given ? '#dfe8f5' : (r + c) % 2 ? '#f0e6cf' : '#f7f0de', 'data-role': 'floor', 'data-cell': i }, gBg);
    }
  };
  const drawHi = (): void => {
    gHi.replaceChildren();
    if (sel < 0) return;
    const sr = Math.floor(sel / n);
    const sc = sel % n;
    for (let i = 0; i < N; i++) {
      if (p.wall[i]) continue;
      const same = val[sel] && val[i] === val[sel];
      const line = Math.floor(i / n) === sr || i % n === sc;
      if (!same && !line) continue;
      mk('rect', { x: px(i) + 1, y: py(i) + 1, width: t - 2, height: t - 2, rx: rad(), fill: same ? '#9179d1' : '#9179d1', 'fill-opacity': same ? 0.22 : 0.09 }, gHi);
    }
  };
  /** 不等号: となりあう 2 マスの さかいに、とがった 側が 低い タワーを さす 三角（> < の かたち） */
  const drawIneq = (): void => {
    gIneq.replaceChildren();
    const h = Math.max(8, t * 0.32); // さかい線に そった 長さ（ひらき）
    const d = Math.max(5, t * 0.19); // さかい線を またぐ ふかさの 半分
    for (const [a, b] of p.ineq) {
      const bad = errs.cells.has(a) && errs.cells.has(b);
      const horiz = Math.floor(a / n) === Math.floor(b / n);
      const hi = Math.max(a, b);
      const x = horiz ? px(hi) : px(hi) + t / 2; // さかい線の 中点
      const y = horiz ? py(hi) + t / 2 : py(hi);
      const smallFirst = a < b; // 小さい 側が 左・上
      const tip = smallFirst ? -d : d;
      const pts = horiz ? `${x + tip},${y} ${x - tip},${y - h / 2} ${x - tip},${y + h / 2}` : `${x},${y + tip} ${x - h / 2},${y - tip} ${x + h / 2},${y - tip}`;
      mk('polygon', { points: pts, fill: bad ? '#d12f3a' : '#6b55b8', stroke: '#fff', 'stroke-width': 1.6, 'stroke-linejoin': 'round', 'data-role': 'ineq', 'data-a': a, 'data-b': b }, gIneq);
    }
  };
  const drawMemo = (): void => {
    gMemo.replaceChildren();
    const fs = Math.max(8, t * 0.27);
    for (let i = 0; i < N; i++) {
      if (val[i] || !memo[i]) continue;
      for (let v = 1; v <= n; v++) {
        if (!(memo[i]! & (1 << v))) continue;
        const col = (v - 1) % 3;
        const row = Math.floor((v - 1) / 3);
        const tx = mk('text', { x: px(i) + t * (0.2 + 0.3 * col), y: py(i) + t * (0.3 + 0.28 * row) + fs * 0.36, 'text-anchor': 'middle', 'font-size': fs, 'font-weight': 700, fill: '#6b55b8', 'font-family': 'system-ui,sans-serif', 'data-role': 'memo', 'data-cell': i, 'data-v': v }, gMemo);
        tx.textContent = String(v);
      }
    }
  };
  const drawErrors = (): void => {
    gErr.replaceChildren();
    for (const i of errs.cells) {
      mk('rect', { x: px(i) + 2, y: py(i) + 2, width: t - 4, height: t - 4, rx: rad(), fill: '#e5484d', 'fill-opacity': 0.16, stroke: '#d12f3a', 'stroke-width': 2.6, class: 'err-in', 'data-role': 'err', 'data-cell': i }, gErr);
      const s = Math.max(5, t * 0.15);
      const x = px(i) + t - s - 5;
      const y = py(i) + 5;
      mk('path', { d: `M${x} ${y} l${s} ${s} M${x + s} ${y} l${-s} ${s}`, stroke: '#d12f3a', 'stroke-width': 2.4, 'stroke-linecap': 'round', fill: 'none', class: 'err-in' }, gErr);
    }
  };
  const drawSel = (): void => {
    gSel.replaceChildren();
    if (sel < 0) return;
    mk('rect', { x: px(sel) + 1.5, y: py(sel) + 1.5, width: t - 3, height: t - 3, rx: rad(), fill: 'none', stroke: '#7a5fd0', 'stroke-width': 3.4, 'data-role': 'sel', 'data-cell': sel }, gSel);
  };

  // ---- ヒント表示 ----
  const clearHint = (): void => {
    window.clearTimeout(hintTimer);
    curHint = null;
    gHint.replaceChildren();
  };
  const drawHint = (): void => {
    gHint.replaceChildren();
    const h = curHint;
    if (!h || h.kind === 'done') return;
    const col = '#ff9d2e';
    const r = rad();
    if (h.kind === 'mistake') {
      for (const c of h.cells) mk('rect', { x: px(c) + 2, y: py(c) + 2, width: t - 4, height: t - 4, rx: r, fill: col, 'fill-opacity': 0.25, stroke: col, 'stroke-width': 3.6, class: 'hint-ring', 'data-role': 'hint-mistake', 'data-cell': c }, gHint);
      for (const k of h.clues) {
        const b = clueBox(k);
        mk('rect', { x: b.x + 1, y: b.y + 1, width: b.w - 2, height: b.h - 2, rx: r, fill: 'none', stroke: col, 'stroke-width': 3.2, class: 'hint-ring', 'data-role': 'hint-clue' }, gHint);
      }
      return;
    }
    for (const c of h.why) mk('rect', { x: px(c) + 3, y: py(c) + 3, width: t - 6, height: t - 6, rx: r, fill: 'none', stroke: col, 'stroke-width': 2.6, 'stroke-dasharray': '6 5', class: 'hint-ring', 'data-role': 'hint-why', 'data-cell': c }, gHint);
    for (const k of h.clues) {
      const b = clueBox(k);
      mk('rect', { x: b.x + 1, y: b.y + 1, width: b.w - 2, height: b.h - 2, rx: r, fill: col, 'fill-opacity': 0.22, stroke: col, 'stroke-width': 3, class: 'hint-ring', 'data-role': 'hint-clue' }, gHint);
    }
    mk('rect', { x: px(h.cell) + 2, y: py(h.cell) + 2, width: t - 4, height: t - 4, rx: r, fill: col, 'fill-opacity': 0.28, stroke: col, 'stroke-width': 3.6, class: 'hint-ring', 'data-role': 'hint-target', 'data-cell': h.cell }, gHint);
  };

  // ---- レイアウト（盤の大きさは JS が決める。操作では 1px も動かない）----
  const layout = (): void => {
    const w = wrap.clientWidth;
    const h = wrap.clientHeight;
    const t0 = Math.min(w, h) / (n + 1);
    ct = Math.round(Math.max(22, Math.min(30, t0 * 0.5)));
    t = Math.max(MIN_T, Math.min(MAX_T, Math.floor(Math.min((w - 2 * ct) / n, (h - 2 * ct) / n))));
    const size = n * t + 2 * ct;
    stage.style.width = `${size}px`;
    stage.style.height = `${size}px`;
    board.setAttribute('width', String(size));
    board.setAttribute('height', String(size));
    board.setAttribute('viewBox', `0 0 ${size} ${size}`);
    board.dataset.t = String(t);
    board.dataset.ct = String(ct);
    drawFloor();
    for (const c of cells) if (c) c.key = '?';
    for (let i = 0; i < N; i++) paintCell(i, false);
    redraw();
  };
  const redraw = (): void => {
    drawHi();
    drawIneq();
    drawMemo();
    drawClues();
    drawErrors();
    drawHint();
    drawSel();
  };

  // ---- 表示 ----
  const wt = WORLD_TEXT[wi]!;
  const baseMsg = (): string => (li === 0 ? wt.teach : wt.teach2 && wt.teach2.at === li ? wt.teach2.text : level.id === '1-2' ? `どの行・列にも高さ 1〜${n} を 1 つずつ。周りの数字は見える猫の数` : '');
  const setMsg = (text: string, note = false, ms = 0): void => {
    window.clearTimeout(noteTimer);
    msgEl.textContent = text;
    msgEl.classList.toggle('note', note);
    if (ms) noteTimer = window.setTimeout(() => setMsg(baseMsg()), ms);
  };
  const errMsg = (): string => {
    for (const [a, b] of p.ineq) if (errs.cells.has(a) && errs.cells.has(b) && val[a]! >= val[b]!) return '三角の印と合わないマスがあるよ（赤いマス）';
    if (errs.cells.size) return '同じ高さがかぶってるよ（赤いマス）';
    return '見える猫の数が合わない行・列があるよ（赤い数字）';
  };
  const refresh = (): void => {
    errs = errorCells(p, val);
    undoBtn.disabled = (undoStack.length === 0 && !stash) || cleared;
    redraw();
    const cur = sel >= 0 ? val[sel]! : 0;
    const locked = sel < 0 || p.wall[sel] === 1 || p.given[sel]! > 0 || cleared;
    for (const b of padBtns) {
      b.disabled = locked;
      b.setAttribute('aria-pressed', String(!memoMode && cur === Number(b.dataset.v)));
      const v = Number(b.dataset.v);
      b.classList.toggle('on', memoMode ? sel >= 0 && !val[sel] && (memo[sel]! & (1 << v)) !== 0 : cur === v);
    }
    q<HTMLButtonElement>('.pad-del').disabled = locked || (!val[sel] && !memo[sel]);
  };
  const persist = (): void => {
    if (cleared) return;
    const empty = val.every((v, i) => v === (p.given[i] ?? 0)) && memo.every((m) => m === 0);
    if (empty && hintsUsed === 0) deps.store.dropSave(level.id);
    else deps.store.setProgress(level.id, { s: Array.from(val).join(''), m: Array.from(memo, (m) => m.toString(16)).join(','), h: hintsUsed });
  };
  const repaintAll = (pop: number[] = []): void => {
    for (let i = 0; i < N; i++) paintCell(i, pop.includes(i));
  };

  // ---- クリア ----
  const win = (): void => {
    cleared = true;
    clearHint();
    window.clearTimeout(noteTimer);
    setMsg('');
    sel = -1;
    const stn = deps.store.record(level.id, hintsUsed);
    refresh();
    board.classList.add('solved');
    root.classList.add('is-cleared');
    let k = 0;
    for (let i = 0; i < N; i++) {
      const g = cells[i]!.g.firstElementChild as SVGGElement | null;
      if (!g || p.wall[i]) continue;
      g.classList.add('win');
      g.style.setProperty('--wd', `${(k++ % 8) * 60 + 300}ms`);
    }
    later(() => sfx.clear(), noMotion ? 0 : 400);
    if (!noMotion) {
      for (let i = 0; i < 14; i++) {
        const sp = document.createElement('i');
        sp.className = 'spark';
        sp.style.left = `${6 + Math.random() * 88}%`;
        sp.style.top = `${6 + Math.random() * 88}%`;
        sp.style.animationDelay = `${0.4 + Math.random() * 0.5}s`;
        sp.textContent = '✦';
        stage.appendChild(sp);
      }
    }
    srEl.textContent = '全部たてたよ';
    overlayTimer = window.setTimeout(() => {
      if (disposed) return;
      q('.message-stars').innerHTML = stars(stn);
      q('.message-sub').textContent = hintsUsed ? `ヒント ${hintsUsed} 回` : 'ヒントなし';
      q('.game-message').hidden = false;
    }, noMotion ? 300 : 1400);
  };

  // ---- 書きこみ ----
  const snap = (): void => {
    undoStack.push({ v: val.slice(), m: memo.slice() });
    if (undoStack.length > 400) undoStack.shift();
    stash = null;
  };
  const editable = (i: number): boolean => i >= 0 && !p.wall[i] && !p.given[i];
  const afterEdit = (kind: 'place' | 'erase' | 'memo', v: number): void => {
    const eb = errs.cells.size + errs.clues.size;
    refresh();
    persist();
    if (kind !== 'memo' && isSolved(p, val)) {
      win();
      return;
    }
    if (kind === 'place') sfx.place(v, n);
    else if (kind === 'memo') sfx.memo();
    else sfx.erase();
    const now = errs.cells.size + errs.clues.size;
    if (now) {
      if (now > eb || !msgEl.classList.contains('note')) {
        setMsg(errMsg(), true);
        if (now > eb) sfx.wrong();
      }
    } else if (msgEl.classList.contains('note')) setMsg(baseMsg());
  };
  const enter = (v: number): void => {
    if (cleared) return;
    if (sel < 0) {
      setMsg('先にマスをタップしてえらんでね', true, 2200);
      return;
    }
    if (!editable(sel) || v < 1 || v > n) return;
    if (curHint) clearHint();
    if (memoMode) {
      if (val[sel]) {
        setMsg('メモは空のマスに書けるよ', true, 1800);
        return;
      }
      snap();
      memo[sel]! ^= 1 << v;
      afterEdit('memo', v);
      return;
    }
    snap();
    if (val[sel] === v) {
      val[sel] = 0;
      paintCell(sel, false);
      afterEdit('erase', v);
      return;
    }
    val[sel] = v;
    memo[sel] = 0;
    // 同じ 行・列の メモから その 高さを 消す
    const r = Math.floor(sel / n);
    const c = sel % n;
    for (let k = 0; k < n; k++) {
      memo[r * n + k]! &= ~(1 << v);
      memo[k * n + c]! &= ~(1 << v);
    }
    paintCell(sel, true);
    afterEdit('place', v);
  };
  const erase = (): void => {
    if (cleared || !editable(sel)) return;
    if (!val[sel] && !memo[sel]) return;
    if (curHint) clearHint();
    snap();
    if (val[sel]) val[sel] = 0;
    else memo[sel] = 0;
    paintCell(sel, false);
    afterEdit('erase', 0);
  };
  const select = (i: number): void => {
    if (cleared) return;
    if (i === sel) return;
    sel = i;
    if (i >= 0) sfx.select();
    refresh();
  };

  // ---- ポインタ（タップで マスを えらぶ）----
  // 指は まっすぐ 動かない。触って いるあいだの 位置の 平均（重心）で マスを 決める。
  // 触れてから 離すまでに TAP_PX より 動いたら タップでは ない。さかい線の ぎわは えらばない。
  interface Touch {
    id: number;
    x: number;
    y: number;
    sx: number;
    sy: number;
    cnt: number;
    far: number;
  }
  const track = (d: Touch, ev: PointerEvent): void => {
    d.sx += ev.clientX;
    d.sy += ev.clientY;
    d.cnt++;
    d.far = Math.max(d.far, Math.hypot(ev.clientX - d.x, ev.clientY - d.y));
  };
  const begin = (ev: PointerEvent): Touch => ({ id: ev.pointerId, x: ev.clientX, y: ev.clientY, sx: ev.clientX, sy: ev.clientY, cnt: 1, far: 0 });
  let down: Touch | null = null;
  /** 画面の 座標 → マス（-2 = 盤の 外の 帯、-3 = さかい線の ぎわ） */
  const cellAt = (cx: number, cy: number): number => {
    const r = board.getBoundingClientRect();
    const x = cx - r.left - ct;
    const y = cy - r.top - ct;
    if (x < 0 || y < 0 || x >= n * t || y >= n * t) return -2;
    const fx = (x / t) % 1;
    const fy = (y / t) % 1;
    const col = Math.floor(x / t);
    const row = Math.floor(y / t);
    if ((fx < DEAD && col > 0) || (fx > 1 - DEAD && col < n - 1) || (fy < DEAD && row > 0) || (fy > 1 - DEAD && row < n - 1)) return -3;
    return row * n + col;
  };
  const onDown = (ev: PointerEvent): void => {
    if (cleared || down || (ev.pointerType === 'mouse' && ev.button !== 0)) return;
    ev.preventDefault();
    down = begin(ev);
  };
  const onMove = (ev: PointerEvent): void => {
    if (down && ev.pointerId === down.id) track(down, ev);
  };
  const onUp = (ev: PointerEvent): void => {
    const d = down;
    if (!d || ev.pointerId !== d.id) return;
    down = null;
    track(d, ev);
    if (d.far > TAP_PX) return;
    const c = cellAt(d.sx / d.cnt, d.sy / d.cnt);
    if (c === -2) select(-1);
    else if (c >= 0 && !p.wall[c]) select(c);
  };
  const onCancel = (ev: PointerEvent): void => {
    if (down && ev.pointerId === down.id) down = null;
  };

  // 数字パッドも おなじ 考え方（click だと 指が 少し 動くだけで 不発に なる）。キーボードの click（detail 0）は そのまま 受ける
  let padDown: Touch | null = null;
  const pressPad = (pad: HTMLButtonElement): void => {
    if (pad.disabled) return;
    if (pad.classList.contains('pad-del')) erase();
    else enter(Number(pad.dataset.v));
  };
  const onPadDown = (ev: PointerEvent): void => {
    if (padDown || !(ev.target as HTMLElement).closest('.pad-btn') || (ev.pointerType === 'mouse' && ev.button !== 0)) return;
    padDown = begin(ev);
  };
  const onPadMove = (ev: PointerEvent): void => {
    if (padDown && ev.pointerId === padDown.id) track(padDown, ev);
  };
  const onPadUp = (ev: PointerEvent): void => {
    const d = padDown;
    if (!d || ev.pointerId !== d.id) return;
    padDown = null;
    track(d, ev);
    if (d.far > TAP_PX) return;
    const mx = d.sx / d.cnt;
    const my = d.sy / d.cnt;
    let best: HTMLButtonElement | null = null;
    let bd = 7; // ボタンの 外 7px までは ひろう
    for (const b of Array.from(root.querySelectorAll<HTMLButtonElement>('.pad-btn'))) {
      const r = b.getBoundingClientRect();
      const dx = Math.max(r.left - mx, 0, mx - r.right);
      const dy = Math.max(r.top - my, 0, my - r.bottom);
      const dist = Math.hypot(dx, dy) + (dx === 0 && dy === 0 ? 0 : 0.01);
      const ctr = Math.abs(mx - (r.left + r.right) / 2);
      if (dist < bd || (dist === bd && best && ctr < Math.abs(mx - (best.getBoundingClientRect().left + best.getBoundingClientRect().right) / 2))) {
        bd = dist;
        best = b;
      }
    }
    if (best) pressPad(best);
  };
  const onPadCancel = (ev: PointerEvent): void => {
    if (padDown && ev.pointerId === padDown.id) padDown = null;
  };

  const restore = (s2: Snap): void => {
    val = s2.v.slice();
    memo = s2.m.slice();
    repaintAll();
    refresh();
    persist();
    if (errs.cells.size || errs.clues.size) setMsg(errMsg(), true);
    else setMsg(baseMsg());
  };
  const undo = (): void => {
    if (cleared) return;
    clearHint();
    if (undoStack.length) restore(undoStack.pop()!);
    else if (stash) {
      const sh = stash;
      undoStack = sh.undo;
      stash = null;
      restore(sh.cur);
    } else return;
    sfx.back();
  };
  const retry = (): void => {
    if (cleared) return;
    clearHint();
    if (val.every((v, i) => v === (p.given[i] ?? 0)) && memo.every((m) => m === 0)) return;
    stash = { cur: { v: val.slice(), m: memo.slice() }, undo: undoStack };
    undoStack = [];
    sfx.back();
    const v0 = new Int8Array(N);
    for (let i = 0; i < N; i++) if (p.given[i]) v0[i] = p.given[i]!;
    restore({ v: v0, m: new Uint16Array(N) });
  };
  const doHint = (): void => {
    if (cleared) return;
    clearHint();
    const h = hintFor(p, val, level.sol);
    if (h.kind === 'done') return;
    sfx.hint();
    hintsUsed++;
    curHint = h;
    if (h.kind === 'move') {
      sel = h.cell;
      refresh();
      setMsg(`${h.name} ― ${h.text}`, true);
    } else setMsg(h.text, true);
    drawHint();
    persist();
    hintTimer = window.setTimeout(() => {
      clearHint();
      setMsg(baseMsg());
    }, 12000);
  };

  // ---- メモの きりかえ ----
  const MODE_ICO = {
    off: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 19l1-4 9.5-9.5a1.6 1.6 0 0 1 2.3 0l.7.7a1.6 1.6 0 0 1 0 2.3L9 18z" fill="#9179d1" /></svg>',
    on: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 19l1-4 9.5-9.5a1.6 1.6 0 0 1 2.3 0l.7.7a1.6 1.6 0 0 1 0 2.3L9 18z" fill="#fff" /></svg>',
  };
  const setMode = (on: boolean): void => {
    memoMode = on;
    modeBtn.classList.toggle('is-memo', on);
    modeBtn.setAttribute('aria-pressed', String(on));
    modeBtn.querySelector('.mode-ico')!.innerHTML = on ? MODE_ICO.on : MODE_ICO.off;
    modeBtn.querySelector('.mode-txt')!.textContent = on ? 'メモ中' : 'メモ';
    root.classList.toggle('memo-on', on);
    refresh();
  };
  setMode(false);

  // もどすを おしつづけると 連続で もどる
  let holdTimer = 0;
  let holdRepeat = false;
  const stopHold = (): void => {
    window.clearTimeout(holdTimer);
    window.clearInterval(holdTimer);
  };
  const onHoldDown = (ev: PointerEvent): void => {
    if (!(ev.target as HTMLElement).closest('.undo-btn') || undoBtn.disabled) return;
    holdRepeat = false;
    stopHold();
    holdTimer = window.setTimeout(() => {
      holdRepeat = true;
      undo();
      holdTimer = window.setInterval(() => {
        if (undoBtn.disabled) stopHold();
        else undo();
      }, 110);
    }, 420);
  };

  const onClick = (ev: Event): void => {
    const el = ev.target as HTMLElement;
    if (el.closest('.undo-btn') && holdRepeat) {
      holdRepeat = false;
      return;
    }
    const pad = el.closest<HTMLButtonElement>('.pad-btn');
    if (pad) {
      if ((ev as MouseEvent).detail === 0) pressPad(pad);
    } else if (el.closest('.mode-btn')) setMode(!memoMode);
    else if (el.closest('.back-btn')) deps.go({ screen: 'select' });
    else if (el.closest('.help-btn')) openHelpSheet();
    else if (el.closest('.settings-btn')) openSettingsSheet();
    else if (el.closest('.undo-btn')) undo();
    else if (el.closest('.retry-btn')) retry();
    else if (el.closest('.hint-btn')) doHint();
    else if (el.closest('.next-btn') && next) deps.go({ screen: 'play', levelId: next });
    else if (el.closest('.again-btn')) deps.go({ screen: 'play', levelId: level.id });
    else if (el.closest('.select-btn')) deps.go({ screen: 'select' });
  };
  const onKey = (ev: KeyboardEvent): void => {
    if (document.querySelector('.overlay:not([hidden]):not(.game-message)') || ev.ctrlKey || ev.metaKey) return;
    if (/^[1-9]$/.test(ev.key)) enter(Number(ev.key));
    else if (ev.key === 'Backspace' || ev.key === 'Delete' || ev.key === '0') erase();
    else if (ev.key === 'm' || ev.key === 'M') setMode(!memoMode);
    else if (ev.key === 'z') undo();
    else if (ev.key.startsWith('Arrow') && sel >= 0) {
      const dx = ev.key === 'ArrowLeft' ? -1 : ev.key === 'ArrowRight' ? 1 : 0;
      const dy = ev.key === 'ArrowUp' ? -1 : ev.key === 'ArrowDown' ? 1 : 0;
      const x = Math.max(0, Math.min(n - 1, (sel % n) + dx));
      const y = Math.max(0, Math.min(n - 1, Math.floor(sel / n) + dy));
      if (!p.wall[y * n + x]) select(y * n + x);
    } else return;
    ev.preventDefault();
  };
  const noCtx = (ev: Event): void => ev.preventDefault();
  root.addEventListener('click', onClick);
  root.addEventListener('pointerdown', onHoldDown);
  root.addEventListener('pointerup', stopHold);
  root.addEventListener('pointercancel', stopHold);
  root.addEventListener('pointerleave', stopHold);
  board.addEventListener('pointerdown', onDown);
  board.addEventListener('pointermove', onMove);
  board.addEventListener('pointerup', onUp);
  board.addEventListener('pointercancel', onCancel);
  board.addEventListener('contextmenu', noCtx);
  const padEl = q('.pad');
  padEl.addEventListener('pointerdown', onPadDown);
  padEl.addEventListener('pointermove', onPadMove);
  padEl.addEventListener('pointerup', onPadUp);
  padEl.addEventListener('pointercancel', onPadCancel);
  document.addEventListener('gesturestart', noCtx);
  document.addEventListener('keydown', onKey);
  const ro = new ResizeObserver(() => layout());
  ro.observe(wrap);
  window.addEventListener('orientationchange', layout);

  // ---- 開始（途中保存が あれば 戻す）----
  const saved = deps.store.progress(level.id);
  if (saved && saved.s.length === N) {
    const v2 = Int8Array.from(saved.s, (c) => Number(c));
    for (let i = 0; i < N; i++) if (p.wall[i]) v2[i] = 0;
    for (let i = 0; i < N; i++) if (p.given[i]) v2[i] = p.given[i]!;
    const ms = saved.m.split(',').map((x) => parseInt(x, 16) || 0);
    if (!isSolved(p, v2)) {
      val = v2;
      if (ms.length === N) memo = Uint16Array.from(ms);
      hintsUsed = saved.h;
    }
  }
  layout();
  refresh();
  setMsg(errs.cells.size || errs.clues.size ? errMsg() : baseMsg(), errs.cells.size + errs.clues.size > 0);

  return () => {
    disposed = true;
    window.clearTimeout(hintTimer);
    window.clearTimeout(noteTimer);
    window.clearTimeout(overlayTimer);
    for (const id of timers) window.clearTimeout(id);
    ro.disconnect();
    window.removeEventListener('orientationchange', layout);
    document.removeEventListener('gesturestart', noCtx);
    document.removeEventListener('keydown', onKey);
    root.removeEventListener('click', onClick);
    root.removeEventListener('pointerdown', onHoldDown);
    root.removeEventListener('pointerup', stopHold);
    root.removeEventListener('pointercancel', stopHold);
    root.removeEventListener('pointerleave', stopHold);
    stopHold();
  };
}
