// 320px タッチの 誤爆を 測る（常設の 監査）。
//   node scripts/touch-audit.mjs <url> [面] [回数]   例: node scripts/touch-audit.mjs http://localhost:5412 8-3 600
// ぶれモデル（仮定）: 狙いの ずれ z0 ~ N(0, σ²)、そのあと 6 歩で AR(1)（ρ=0.8、定常 σ）に ゆれて 離す。
//   マス: 中心を 狙って タップ → 選ばれた マスが 狙いと 同じか（誤爆 = 別の マス、不発 = 選ばれない）
//   パッド: 数字ボタンの 中心を 狙って タップ → 入った 数が 狙いと 同じか
import { launch } from './pw.mjs';
const [url = 'http://localhost:5412', id = '8-3', count = '600'] = process.argv.slice(2);
const SIGMAS = (process.env.SIGMAS ?? '5,7').split(',').map(Number);
const mulberry = (a) => () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const gauss = (r) => Math.sqrt(-2 * Math.log(1 - r())) * Math.cos(2 * Math.PI * r());

const b = await launch();
const ctx = await b.newContext({ viewport: { width: 320, height: 568 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 });
const pg = await ctx.newPage();
await pg.goto(`${url}/?mute#/`);
await pg.evaluate(() => { const d = {}; for (let w = 1; w <= 8; w++) for (let l = 1; l <= 5; l++) d[`${w}-${l}`] = { stars: 1 }; localStorage.setItem('miharashi:v1', JSON.stringify(d)); localStorage.removeItem('miharashi:save:v1'); localStorage.removeItem('miharashi:save:v2'); });
await pg.goto(`${url}/?mute#/play/${id}`);
await pg.reload();
await pg.waitForSelector('.board');
await pg.waitForTimeout(400);
const cdp = await ctx.newCDPSession(pg);
const touch = async (type, x, y) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y, id: 1 }] });
const ease = (ms) => pg.waitForTimeout(ms);
const tap = async (cx, cy, sigma, r) => {
  const rho = 0.8, k = Math.sqrt(1 - rho * rho);
  let zx = gauss(r) * sigma, zy = gauss(r) * sigma;
  await touch('touchStart', cx + zx, cy + zy);
  for (let s = 0; s < 6; s++) { zx = rho * zx + k * sigma * gauss(r); zy = rho * zy + k * sigma * gauss(r); await touch('touchMove', cx + zx, cy + zy); }
  await touch('touchEnd', 0, 0);
};
const geo = await pg.evaluate(() => {
  const bd = document.querySelector('.board'), r = bd.getBoundingClientRect();
  const walls = [...document.querySelectorAll('[data-role=floor]')].map((e) => ({ i: +e.dataset.cell, fill: e.getAttribute('fill') }));
  return { x: r.left, y: r.top, t: +bd.dataset.t, ct: +bd.dataset.ct, n: Math.round(Math.sqrt(walls.length)), walls: walls.filter((w) => w.fill === '#d9d0bd' || w.fill === '#dfe8f5').map((w) => w.i) };
});
const { n, t, ct } = geo;
const targets = []; for (let i = 0; i < n * n; i++) if (!geo.walls.includes(i)) targets.push(i);
const selected = () => pg.evaluate(() => { const e = document.querySelector('[data-role=sel]'); return e ? +e.dataset.cell : -1; });
const out = { id, n, t, ct, cell: {}, pad: {} };
for (const sigma of SIGMAS) {
  const r = mulberry(1234 + sigma);
  let ok = 0, wrong = 0, none = 0;
  const N = +count;
  for (let a = 0; a < N; a++) {
    // いったん 何も えらんでいない 状態へ（帯の まんなかを 正確に タップ）
    await tap(geo.x + ct + t * 1.5, geo.y + ct / 2, 0, r);
    const tg = targets[Math.floor(r() * targets.length)];
    await tap(geo.x + ct + (tg % n + 0.5) * t, geo.y + ct + (Math.floor(tg / n) + 0.5) * t, sigma, r);
    await ease(8);
    const s = await selected();
    if (s === tg) ok++; else if (s < 0) none++; else wrong++;
  }
  out.cell[sigma] = { N, ok, wrong, none, wrongPct: +(100 * wrong / N).toFixed(2), nonePct: +(100 * none / N).toFixed(2) };
}
// パッド（マスを 1 つ えらんだ 状態で 数字ボタンを 狙う）
const free = targets.find((i) => !geo.walls.includes(i));
await tap(geo.x + ct + (free % n + 0.5) * t, geo.y + ct + (Math.floor(free / n) + 0.5) * t, 0, mulberry(1));
const pads = await pg.evaluate(() => [...document.querySelectorAll('.pad-btn[data-v]')].map((e) => { const r = e.getBoundingClientRect(); return { v: +e.dataset.v, x: r.left + r.width / 2, y: r.top + r.height / 2, w: r.width, h: r.height }; }));
out.padSize = `${pads[0].w.toFixed(1)}x${pads[0].h.toFixed(1)}`;
for (const sigma of SIGMAS) {
  const r = mulberry(99 + sigma);
  let ok = 0, wrong = 0, none = 0;
  const N = +count;
  for (let a = 0; a < N; a++) {
    const tg = pads[Math.floor(r() * pads.length)];
    await tap(tg.x, tg.y, sigma, r);
    await ease(8);
    const on = await pg.evaluate(() => { const e = document.querySelector('.pad-btn.on'); return e ? +e.dataset.v : 0; });
    if (on === tg.v) ok++; else if (on === 0) none++; else wrong++;
    // 消す（正確に）
    const del = await pg.evaluate(() => { const e = document.querySelector('.pad-del').getBoundingClientRect(); return [e.left + e.width / 2, e.top + e.height / 2]; });
    if (on) await tap(del[0], del[1], 0, r);
    await tap(geo.x + ct + (free % n + 0.5) * t, geo.y + ct + (Math.floor(free / n) + 0.5) * t, 0, r); // 選び直し（消した後も 選択は 残る）
  }
  out.pad[sigma] = { N, ok, wrong, none, wrongPct: +(100 * wrong / N).toFixed(2), nonePct: +(100 * none / N).toFixed(2) };
}
console.log(JSON.stringify(out, null, 1));
await b.close();
