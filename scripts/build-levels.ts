// 面を 作って src/levels.json に 書く。  npm run levels   （引数 1〜8: そのワールドだけ → scripts/lv-w<n>.tmp.json / combine: 合わせて levels.json）
// 面の番号（ワールド・面）→ 種 → 同じ 面。 正解の 盤を 先に 作り、手がかり（見える数・最初の 高さ・不等号）を すこしずつ 抜いて、
// 「段 cap までの 手筋だけで 解ける」まま 最小に ちかづける。 条件に 合う 候補を K 個 集めて、手がかりの 量が ワールド内で 単調に なる ものを 選ぶ。
import { readFileSync, writeFileSync } from 'node:fs';
import { RULE_NAME, WORLD_TEXT, humanSolve, puzOf, solveAll, tierOf, visibleCount, type LevelDef, type RuleId } from '../src/logic.ts';
import { hash2, mulberry32 } from '../src/rng.ts';

import { PLAN, type Plan } from './plan.ts';
import { hardOf } from './hard.ts';
const K = Number(process.env.K ?? 10);
const GROW = 1.12; // 同じ 盤・段の 中で、前の 面より これだけ 難しく したい（重み。条件では ない）

function randomGrid(n: number, rnd: () => number, diag: boolean, walls: number[]): number[] | null {
  const g = new Array<number>(n * n).fill(0);
  const isWall = new Set(walls);
  let nodes = 0;
  const rec = (i: number): boolean => {
    if (i === n * n) return true;
    if (++nodes > 60000) return false;
    if (isWall.has(i)) return rec(i + 1);
    const r = Math.floor(i / n);
    const c = i % n;
    const vs = Array.from({ length: n }, (_, k) => k + 1);
    for (let k = n - 1; k > 0; k--) {
      const j = Math.floor(rnd() * (k + 1));
      [vs[k], vs[j]] = [vs[j]!, vs[k]!];
    }
    for (const v of vs) {
      let ok = true;
      for (let k = 0; k < n && ok; k++) if (g[r * n + k] === v || g[k * n + c] === v) ok = false;
      if (ok && diag) {
        if (r === c) for (let k = 0; k < r && ok; k++) if (g[k * n + k] === v) ok = false;
        if (r + c === n - 1) for (let k = 0; k < r && ok; k++) if (g[k * n + (n - 1 - k)] === v) ok = false;
      }
      if (!ok) continue;
      g[i] = v;
      if (rec(i + 1)) return true;
      g[i] = 0;
      if (nodes > 60000) return false;
    }
    return false;
  };
  return rec(0) ? g : null;
}

function pickWalls(n: number, k: number, rnd: () => number): number[] {
  const rows = new Set<number>();
  const cols = new Set<number>();
  const out: number[] = [];
  let guard = 0;
  while (out.length < k && guard++ < 200) {
    const r = Math.floor(rnd() * n);
    const c = Math.floor(rnd() * n);
    // 角には おかない（かべの 意味が うすい）。同じ 行・列に 2 つは おかない
    if (rows.has(r) || cols.has(c)) continue;
    rows.add(r);
    cols.add(c);
    out.push(r * n + c);
  }
  return out;
}

interface Cand {
  def: LevelDef;
  dens: number;
  hard: number;
  tier: number;
  nCl: number;
  nG: number;
  nI: number;
}
const countsOf = (d: LevelDef): { nCl: number; nG: number; nI: number } => ({
  nCl: d.cl.filter((x) => x > 0).length,
  nG: [...d.givens].filter((c) => c !== '0').length,
  nI: d.ineq.length,
});
export const densityOf = (d: LevelDef): number => {
  const c = countsOf(d);
  return (c.nCl + c.nG + c.nI) / (4 * d.n);
};

const why: Record<string, number> = {};
const no = (k: string): null => {
  why[k] = (why[k] ?? 0) + 1;
  return null;
};
function attempt(w: number, j: number, pl: Plan, rnd: () => number): Cand | null {
  const n = pl.sizes[j]!;
  const cap = pl.tiers[j]!;
  const walls = pl.walls ? pickWalls(n, pl.walls[j]!, rnd) : [];
  const g = randomGrid(n, rnd, !!pl.diag, walls);
  if (!g) return no('grid');
  const N = n * n;
  const cl: number[] = [];
  for (let c = 0; c < n; c++) cl.push(visibleCount(Array.from({ length: n }, (_, k) => g[k * n + c]!)));
  for (let c = 0; c < n; c++) cl.push(visibleCount(Array.from({ length: n }, (_, k) => g[(n - 1 - k) * n + c]!)));
  for (let r = 0; r < n; r++) cl.push(visibleCount(Array.from({ length: n }, (_, k) => g[r * n + k]!)));
  for (let r = 0; r < n; r++) cl.push(visibleCount(Array.from({ length: n }, (_, k) => g[r * n + (n - 1 - k)]!)));
  const givens = new Array<string>(N).fill('0');
  if (pl.givens) {
    let k = 0;
    let guard = 0;
    while (k < pl.givens && guard++ < 500) {
      const c = Math.floor(rnd() * N);
      if (givens[c] !== '0' || g[c] === 0) continue;
      givens[c] = String(g[c]);
      k++;
    }
  }
  const ineq: [number, number][] = [];
  if (pl.ineq) {
    const all: [number, number][] = [];
    for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) {
      const a = r * n + c;
      if (c + 1 < n && g[a] && g[a + 1]) all.push(g[a]! < g[a + 1]! ? [a, a + 1] : [a + 1, a]);
      if (r + 1 < n && g[a] && g[a + n]) all.push(g[a]! < g[a + n]! ? [a, a + n] : [a + n, a]);
    }
    for (let k = all.length - 1; k > 0; k--) {
      const q = Math.floor(rnd() * (k + 1));
      [all[k], all[q]] = [all[q]!, all[k]!];
    }
    ineq.push(...all);
  }
  let def: LevelDef = { id: `${w + 1}-${j + 1}`, n, sol: g.join(''), cl, givens: givens.join(''), diag: !!pl.diag, ineq, tier: 0 };
  if (!humanSolve(puzOf(def), cap).solved) return no('full-unsolvable');
  // 抜く 候補（順番は でたらめ）
  type Item = { t: 'c' | 'g' | 'i'; k: number };
  const items: Item[] = [];
  cl.forEach((x, k) => x > 0 && items.push({ t: 'c', k }));
  givens.forEach((x, k) => x !== '0' && items.push({ t: 'g', k }));
  ineq.forEach((_, k) => items.push({ t: 'i', k }));
  for (let k = items.length - 1; k > 0; k--) {
    const q = Math.floor(rnd() * (k + 1));
    [items[k], items[q]] = [items[q]!, items[k]!];
  }
  // 不等号は 最後に、ほぼ 最小まで 抜く（のこった しるしは 手がかりとして 必要なもの）
  items.sort((a, b) => (a.t === 'i' ? 1 : 0) - (b.t === 'i' ? 1 : 0));
  const target = pl.dens[j]!;
  const removedI = new Set<number>();
  let nG = [...def.givens].filter((c) => c !== '0').length;
  for (const it of items) {
    if (it.t !== 'i' && densityOf(def) <= target) break;
    // 不等号の ワールドは 見える数を ある 程度 のこす（検算が おそくなりすぎない・不等号だけで 解く 面に しない）
    if (pl.ineq && it.t === 'c' && def.cl.filter((x) => x > 0).length <= Math.ceil(4 * n * (0.62 - 0.02 * j))) continue;
    let tr: LevelDef;
    if (it.t === 'c') tr = { ...def, cl: def.cl.map((x, k) => (k === it.k ? 0 : x)) };
    else if (it.t === 'g') {
      if (nG <= (pl.minGivens ?? 0)) continue;
      tr = { ...def, givens: def.givens.slice(0, it.k) + '0' + def.givens.slice(it.k + 1) };
    } else {
      removedI.add(it.k);
      tr = { ...def, ineq: ineq.filter((_, k) => !removedI.has(k)) };
      removedI.delete(it.k);
    }
    if (humanSolve(puzOf(tr), cap).solved) {
      def = tr;
      if (it.t === 'g') nG--;
      if (it.t === 'i') removedI.add(it.k);
    }
  }
  if (pl.ineq && def.ineq.length < 1) return no('noineq');
  const p = puzOf(def);
  const tier = tierOf(p);
  if (tier !== cap) return no(`tier${tier}`);
  const need = pl.need[j];
  if (need === 8) {
    // 不等号は 1 つでも 抜くと 解けなくなる ほど 必要（R9 の ならび調べも しるしを 使うので、手筋の 無効化では はかれない）
    if (humanSolve(puzOf({ ...def, ineq: [] }), cap).solved) return no('need');
  } else if (need) {
    const hs = humanSolve(p, cap);
    if ((hs.used[need] ?? 0) < 1 || humanSolve(p, cap, new Set([need])).solved) return no('need');
  }
  if (j === 0) {
    if (pl.walls && !def.sol.includes('0')) return null;
    if (pl.givens && (nG < 1 || humanSolve(puzOf({ ...def, givens: '0'.repeat(N) }), cap).solved)) return null;
  }
  def = { ...def, tier };
  return { def, dens: densityOf(def), hard: hardOf(def), tier, ...countsOf(def) };
}

const arg = process.argv[2] ?? '';
if (arg === 'combine') {
  const all = [1, 2, 3, 4, 5, 6, 7, 8].map((w) => JSON.parse(readFileSync(new URL(`./lv-w${w}.tmp.json`, import.meta.url), 'utf8')));
  writeFileSync(new URL('../src/levels.json', import.meta.url), JSON.stringify(all));
  console.log('combined');
  process.exit(0);
}
const out: { name: string; levels: LevelDef[] }[] = [];
const seen = new Set<string>();
const t00 = Date.now();
for (let w = 0; w < PLAN.length; w++) {
  if (/^[1-8]$/.test(arg) && Number(arg) !== w + 1) continue;
  const pl = PLAN[w]!;
  const levels: LevelDef[] = [];
  let prev = null as Cand | null;
  for (let j = 0; j < 5; j++) {
    const rnd = mulberry32(hash2(w * 10 + j + 1, 20261130));
    const cands: Cand[] = [];
    let tries = 0;
    const t0 = Date.now();
    while (cands.length < K && tries < Number(process.env.MAXTRIES ?? 4000)) {
      tries++;
      const a = attempt(w, j, pl, rnd);
      if (!a) continue;
      if (seen.has(a.def.sol + a.def.cl.join())) continue;
      cands.push(a);
    }
    if (!cands.length) throw new Error(`W${w + 1}-${j + 1} が 作れない（n=${pl.sizes[j]}）${JSON.stringify(why)}`);
    // 手がかりが 前の 面より 多く ならない（盤・段が 同じ とき）ものから、めやすに いちばん ちかい もの
    const same: boolean = !!prev && prev.def.n === pl.sizes[j] && prev.tier === pl.tiers[j];
    let pool: Cand[] = same ? cands.filter((c) => c.dens <= prev!.dens + 1e-9) : cands;
    if (!pool.length) pool = [cands.slice().sort((a, b) => a.dens - b.dens)[0]!];
    // 手がかりの 量が めやすに ちかく、難しさが 山なりに 上がる もの（前の 面の GROW 倍に ちかい）。ワールドの 1 面目は やさしい ほう
    const hmin = Math.min(...pool.map((c) => c.hard));
    const cost = (c: Cand): number => {
      const dc = Math.abs(c.dens - pl.dens[j]!) * 4;
      if (!prev) return dc + 0.7 * Math.log(c.hard / hmin);
      return dc + Math.abs(Math.log(c.hard / (prev.hard * (same ? GROW : 1.2))));
    };
    pool.sort((a: Cand, b: Cand) => cost(a) - cost(b));
    const pick: Cand = pool[0]!;
    seen.add(pick.def.sol + pick.def.cl.join());
    prev = pick;
    levels.push(pick.def);
    console.log(`${w + 1}-${j + 1} n=${pick.def.n} tier=${pick.tier} 数字=${pick.nCl} 置き=${pick.nG} 不等号=${pick.nI} 手がかり量=${pick.dens.toFixed(2)} 難=${pick.hard.toFixed(1)} tries=${tries} ${(Date.now() - t0) / 1000}s ${Object.entries(humanSolve(puzOf(pick.def), pick.tier).used).map(([r, c]) => `${RULE_NAME[Number(r) as RuleId]}×${c}`).join(' ')}`);
    const sols = solveAll(puzOf(pick.def), 2);
    if (sols.length !== 1) throw new Error(`解が ${sols.length} 個`);
  }
  out.push({ name: WORLD_TEXT[w]!.name, levels });
  if (/^[1-8]$/.test(arg)) writeFileSync(new URL(`./lv-w${arg}.tmp.json`, import.meta.url), JSON.stringify(out[0]));
}
if (!/^[1-8]$/.test(arg)) writeFileSync(new URL('../src/levels.json', import.meta.url), JSON.stringify(out));
console.log('done', (Date.now() - t00) / 1000, 's');
