// 監査（npm test）。実装 A（src/logic.ts: 手筋の推論 + 深さ優先）と、まったく別の 実装 B
// （この ファイル: 行ごとの ビット列挙 + 列の 途中経過を 持つ 全探索）が 一致することを 確かめる。
//   一致させるもの: 解の数（1）・解・でたらめ成功率（行ごとの ならべ方の 数）
// そのうえで 面の 並び（盤・手筋の段・手がかりの 量が 単調）・各 ワールドの 手筋の 必須性・ヒント完走（途中・まちがいの あと）・まちがい検出を 測る。
import { readFileSync } from 'node:fs';
import {
  RULE_NAME, WORLD_TEXT, errorCells, hintFor, humanSolve, isSolved, puzOf, randomLog10, solveAll, tierOf, visibleCount, type LevelDef,
} from '../src/logic.ts';
import { mulberry32 } from '../src/rng.ts';
import { PLAN } from './plan.ts';
import { hardOf } from './hard.ts';

const worlds = JSON.parse(readFileSync(new URL('../src/levels.json', import.meta.url), 'utf8')) as { name: string; levels: LevelDef[] }[];
const fails: string[] = [];
const ok = (cond: boolean, msg: string): void => {
  if (!cond) fails.push(msg);
};

// ====== 実装 B ======
/** 全部の 解（盤の 文字列）。方式: 各 行・各 列で「その 行（列）だけで 条件を みたす 並び」を 全部 つくり、
 *  行を 上から えらびながら、できあがる 列の 先頭部分が 列の 並びの 接頭辞に なっているか を 集合で 確かめる。 */
function solveB(d: LevelDef, limit = 3): string[] {
  const n = d.n;
  const idx = (kind: 'r' | 'c', k: number, j: number): number => (kind === 'r' ? k * n + j : j * n + k);
  const lows = new Set(d.ineq.map(([a, b]) => `${a}<${b}`));
  const lines = (kind: 'r' | 'c'): string[][] => {
    const out: string[][] = [];
    for (let k = 0; k < n; k++) {
      const c0 = kind === 'r' ? d.cl[2 * n + k]! : d.cl[k]!;
      const c1 = kind === 'r' ? d.cl[3 * n + k]! : d.cl[n + k]!;
      const res: string[] = [];
      const cur = new Array<number>(n).fill(0);
      const rec = (j: number, used: number): void => {
        if (j === n) {
          const cnt = (rev: boolean): number => {
            let m = 0;
            let c = 0;
            for (let t = 0; t < n; t++) {
              const v = cur[rev ? n - 1 - t : t]!;
              if (v > m) {
                m = v;
                c++;
              }
            }
            return c;
          };
          if (c0 > 0 && cnt(false) !== c0) return;
          if (c1 > 0 && cnt(true) !== c1) return;
          res.push(cur.join(''));
          return;
        }
        const i = idx(kind, k, j);
        if (d.sol[i] === '0') {
          cur[j] = 0;
          rec(j + 1, used);
          return;
        }
        const g = Number(d.givens[i]);
        for (let v = g || 1; v <= (g || n); v++) {
          if (used & (1 << v)) continue;
          if (j > 0) {
            const pi = idx(kind, k, j - 1);
            if (cur[j - 1] && lows.has(`${pi}<${i}`) && !(cur[j - 1]! < v)) continue;
            if (cur[j - 1] && lows.has(`${i}<${pi}`) && !(v < cur[j - 1]!)) continue;
          }
          cur[j] = v;
          rec(j + 1, used | (1 << v));
        }
        cur[j] = 0;
      };
      rec(0, 0);
      out.push(res);
    }
    return out;
  };
  const rowL = lines('r');
  const colL = lines('c');
  const mkPref = (l: string[]): Set<string> => {
    const s = new Set<string>();
    for (const w of l) for (let t = 1; t <= n; t++) s.add(w.slice(0, t));
    return s;
  };
  const rp = rowL.map(mkPref);
  const cp = colL.map(mkPref);
  const sols: string[] = [];
  const g = new Array<string>(n * n).fill('0');
  const rowS = new Array<string>(n).fill('');
  const colS = new Array<string>(n).fill('');
  const rowU = new Array<number>(n).fill(0);
  const colU = new Array<number>(n).fill(0);
  let mainU = 0;
  let antiU = 0;
  // セルごとに 行・列の 接頭辞を 確かめながら 左上から 順に うめる
  const rec = (i: number): void => {
    if (sols.length >= limit) return;
    if (i === n * n) {
      sols.push(g.join(''));
      return;
    }
    const r = Math.floor(i / n);
    const c = i % n;
    const lo = d.sol[i] === '0' ? 0 : 1;
    const hi = d.sol[i] === '0' ? 0 : n;
    for (let v = lo; v <= hi; v++) {
      const bit = v ? 1 << v : 0;
      if (rowU[r]! & bit || colU[c]! & bit) continue;
      const diagMain = d.diag && r === c;
      const diagAnti = d.diag && r + c === n - 1;
      if ((diagMain && mainU & bit) || (diagAnti && antiU & bit)) continue;
      const rs = rowS[r]! + v;
      const cs = colS[c]! + v;
      if (!rp[r]!.has(rs) || !cp[c]!.has(cs)) continue;
      const or = rowS[r]!;
      const oc = colS[c]!;
      rowS[r] = rs;
      colS[c] = cs;
      rowU[r]! |= bit;
      colU[c]! |= bit;
      if (diagMain) mainU |= bit;
      if (diagAnti) antiU |= bit;
      g[i] = String(v);
      rec(i + 1);
      g[i] = '0';
      rowS[r] = or;
      colS[c] = oc;
      rowU[r]! &= ~bit;
      colU[c]! &= ~bit;
      if (diagMain) mainU &= ~bit;
      if (diagAnti) antiU &= ~bit;
    }
  };
  rec(0);
  return sols;
}

/** B の でたらめ成功率: 行ごとの ならべ方 = P(あいている 高さ, あいている マス) を BigInt で 正確に かけて 常用対数 */
function oddsB(d: LevelDef): number {
  const n = d.n;
  let prod = 1n;
  for (let r = 0; r < n; r++) {
    let empty = 0;
    let g = 0;
    for (let c = 0; c < n; c++) {
      const i = r * n + c;
      if (d.sol[i] === '0') continue;
      if (d.givens[i] !== '0') g++;
      else empty++;
    }
    for (let k = 0; k < empty; k++) prod *= BigInt(n - g - k);
  }
  const s = prod.toString();
  const lead = Number(s.slice(0, 15)) / 10 ** Math.min(14, s.length - 1);
  return s.length - 1 + Math.log10(lead);
}

// ====== 面の 検査 ======
const tbl: string[][] = [];
ok(worlds.length === 8, `ワールド数 ${worlds.length}`);
let total = 0;
const tierCount: Record<number, number> = {};
const worldOdds: number[][] = [];
const hardRows: string[] = [];
let hintMax = 0;
let fallback = 0;
let mistakeRuns = 0;
let partialRuns = 0;
let falseAlarm = 0;
let falseTrials = 0;
let dupDetected = 0;
let dupTrials = 0;
let clueDetected = 0;
let clueTrials = 0;
let ineqDetected = 0;
let ineqTrials = 0;
let longText = 0;
const rnd = mulberry32(777);

worlds.forEach((w, wi) => {
  const pl = PLAN[wi]!;
  ok(w.levels.length === 5, `W${wi + 1} の 面数 ${w.levels.length}`);
  let prev: LevelDef | null = null;
  const odds: number[] = [];
  w.levels.forEach((l, li) => {
    total++;
    const id = `${wi + 1}-${li + 1}`;
    ok(l.id === id, `id ${l.id} != ${id}`);
    ok(l.n >= 4 && l.n <= 7 && l.n === pl.sizes[li], `${id} n=${l.n}`);
    const n = l.n;
    const N = n * n;
    ok(l.sol.length === N && l.givens.length === N && l.cl.length === 4 * n, `${id} 長さ`);
    const p = puzOf(l);
    // 手がかりが 正解と 一致（独立に 数えなおす）
    const gv = (i: number): number => Number(l.sol[i]);
    const colV = (c: number, rev: boolean): number => visibleCount(Array.from({ length: n }, (_, k) => gv((rev ? n - 1 - k : k) * n + c)));
    const rowV = (r: number, rev: boolean): number => visibleCount(Array.from({ length: n }, (_, k) => gv(r * n + (rev ? n - 1 - k : k))));
    for (let c = 0; c < n; c++) {
      ok(l.cl[c] === 0 || l.cl[c] === colV(c, false), `${id} 上 ${c} の 数字`);
      ok(l.cl[n + c] === 0 || l.cl[n + c] === colV(c, true), `${id} 下 ${c} の 数字`);
    }
    for (let r = 0; r < n; r++) {
      ok(l.cl[2 * n + r] === 0 || l.cl[2 * n + r] === rowV(r, false), `${id} 左 ${r} の 数字`);
      ok(l.cl[3 * n + r] === 0 || l.cl[3 * n + r] === rowV(r, true), `${id} 右 ${r} の 数字`);
    }
    for (let i = 0; i < N; i++) ok(l.givens[i] === '0' || l.givens[i] === l.sol[i], `${id} 置かれた 高さが 正解と ちがう`);
    for (const [a, b] of l.ineq) {
      ok(gv(a) > 0 && gv(b) > 0 && gv(a) < gv(b), `${id} 不等号が 正解と ちがう`);
      ok((Math.abs(a - b) === 1 && Math.floor(a / n) === Math.floor(b / n)) || Math.abs(a - b) === n, `${id} 不等号が 隣りあって いない`);
    }
    ok(pl.diag ? l.diag : !l.diag, `${id} diag`);
    ok(pl.ineq ? l.ineq.length > 0 : l.ineq.length === 0, `${id} 不等号の 有無`);
    ok(pl.walls ? l.sol.split('').filter((c) => c === '0').length === pl.walls[li] : !l.sol.includes('0'), `${id} かべの 数`);
    ok(pl.givens ? l.givens.split('').some((c) => c !== '0') : !l.givens.split('').some((c) => c !== '0'), `${id} 置かれた 高さの 有無`);
    // A / B の 解
    const T0 = Date.now();
    const a = solveAll(p, 2);
    const T1 = Date.now();
    const b = solveB(l);
    if (process.env.AUDIT_TIME) console.error(id, 'A', T1 - T0, 'ms B', Date.now() - T1, 'ms');
    ok(a.length === 1, `${id} A の 解の数 ${a.length}`);
    ok(b.length === 1, `${id} B の 解の数 ${b.length}`);
    ok(a[0] === l.sol && b[0] === l.sol, `${id} 解が 一致しない`);
    if (process.env.AUDIT_TIME) console.error(id, '// 運の 確率', Date.now() % 100000);
    // 運の 確率
    const oa = randomLog10(p);
    const ob = oddsB(l);
    ok(Math.abs(oa - ob) < 1e-6, `${id} でたらめ成功率 A=${oa} B=${ob}`);
    odds.push(oa);
    if (process.env.AUDIT_TIME) console.error(id, '// 段', Date.now() % 100000);
    // 段
    const t = tierOf(p);
    ok(t === l.tier, `${id} 段 保存=${l.tier} 再計算=${t}`);
    ok(t === pl.tiers[li], `${id} 段 ${t} が 計画の 段 ${pl.tiers[li]} と ちがう`);
    tierCount[t] = (tierCount[t] ?? 0) + 1;
    // ワールド内の 単調（盤 → 段 → 手がかりの 量）
    const dens = (l.cl.filter((x) => x > 0).length + [...l.givens].filter((c) => c !== '0').length + l.ineq.length) / (4 * n);
    if (prev) {
      const pd = (prev.cl.filter((x) => x > 0).length + [...prev.givens].filter((c) => c !== '0').length + prev.ineq.length) / (4 * prev.n);
      ok(l.n >= prev.n && l.tier >= prev.tier, `${id} ワールド内で 盤 / 段が 下がった`);
      if (l.n === prev.n && l.tier === prev.tier) ok(dens <= pd + 1e-9, `${id} 同じ 盤・段で 手がかりが ふえた（${pd.toFixed(2)} → ${dens.toFixed(2)}）`);
    }
    prev = l;
    if (process.env.AUDIT_TIME) console.error(id, '// 手筋の 必須性', Date.now() % 100000);
    // 手筋の 必須性
    const need = pl.need[li];
    if (need === 8) {
      ok(!humanSolve(puzOf({ ...l, ineq: [] }), l.tier).solved, `${id} は 不等号なしでも 解ける`);
    } else if (need) {
      const hs = humanSolve(p, l.tier);
      ok((hs.used[need] ?? 0) >= 1, `${id} で ${RULE_NAME[need]} を 使わない`);
      ok(!humanSolve(p, l.tier, new Set([need])).solved, `${id} は ${RULE_NAME[need]} なしでも 解ける`);
    }
    if (process.env.AUDIT_TIME) console.error(id, '// ヒント: 空の 状', Date.now() % 100000);
    // ヒント: 空の 状態から 手筋だけで 最後まで
    {
      const val = Int8Array.from(l.givens, Number);
      let hints = 0;
      for (; hints < 200 && !isSolved(p, val); hints++) {
        const h = hintFor(p, val, l.sol);
        if (h.kind !== 'move') {
          fails.push(`${id} ヒント ${h.kind}`);
          break;
        }
        if (h.rule === 0) fallback++;
        if (h.text.length + h.name.length > 78) longText++;
        ok(h.v === Number(l.sol[h.cell]) && !val[h.cell], `${id} ヒントが 正解と ちがう`);
        val[h.cell] = h.v;
      }
      ok(isSolved(p, val), `${id} ヒントで 完走できない`);
      hintMax = Math.max(hintMax, hints);
    }
    if (process.env.AUDIT_TIME) console.error(id, '// ヒント: 途中の ', Date.now() % 100000);
    // ヒント: 途中の 正しい 状態 / まちがいの あと から
    for (let r = 0; r < 10; r++) {
      const val = Int8Array.from(l.givens, Number);
      const partial = r % 2 === 0;
      for (let i = 0; i < N; i++) if (l.sol[i] !== '0' && rnd() < 0.35) val[i] = Number(l.sol[i]);
      if (!partial) {
        for (let m = 0; m < 1 + Math.floor(rnd() * 3); m++) {
          const c = Math.floor(rnd() * N);
          if (l.sol[c] === '0' || l.givens[c] !== '0') continue;
          val[c] = 1 + Math.floor(rnd() * n);
        }
        mistakeRuns++;
      } else partialRuns++;
      let guard = 0;
      for (; guard < 300 && !isSolved(p, val); guard++) {
        const h = hintFor(p, val, l.sol);
        if (h.kind === 'done') break;
        if (h.kind === 'mistake') {
          ok(!partial, `${id} 正しい 途中なのに まちがい と 言った`);
          for (const c of h.cells) if (val[c] !== Number(l.sol[c]) && l.givens[c] === '0') val[c] = 0;
          if (!h.cells.length) {
            // 見える数の まちがいだけ: 正解と ちがう マスを ぜんぶ 消す
            for (let c = 0; c < N; c++) if (val[c] !== Number(l.sol[c]) && l.givens[c] === '0') val[c] = 0;
          }
          continue;
        }
        if (h.rule === 0) fallback++;
        val[h.cell] = h.v;
      }
      ok(isSolved(p, val), `${id} 途中 / まちがいの あとから 完走できない`);
    }
    if (process.env.AUDIT_TIME) console.error(id, '// まちがい検出: 正', Date.now() % 100000);
    // まちがい検出: 正解に 向かう 途中の 状態では 赤が 出ない
    for (let r = 0; r < 25; r++) {
      const val = new Int8Array(N);
      for (let i = 0; i < N; i++) if (rnd() < 0.6) val[i] = Number(l.sol[i]);
      falseTrials++;
      const e = errorCells(p, val);
      if (e.cells.size || e.clues.size) falseAlarm++;
    }
    if (process.env.AUDIT_TIME) console.error(id, '// おなじ 高さの か', Date.now() % 100000);
    // おなじ 高さの かぶり は 赤に なる
    for (let r = 0; r < 10; r++) {
      const val = new Int8Array(N);
      const row = Math.floor(rnd() * n);
      const free: number[] = [];
      for (let c = 0; c < n; c++) if (l.sol[row * n + c] !== '0') free.push(row * n + c);
      if (free.length < 2) continue;
      const a1 = free[0]!;
      const a2 = free[free.length - 1]!;
      val[a1] = 1;
      val[a2] = 1;
      dupTrials++;
      const e = errorCells(p, val);
      if (e.cells.has(a1) && e.cells.has(a2)) dupDetected++;
    }
    if (process.env.AUDIT_TIME) console.error(id, '// 見える数と あわな', Date.now() % 100000);
    // 見える数と あわない 並びは 赤い 数字に なる（行を 全部 うめる。見える数が 合わない 並びを えらぶ）
    for (let r = 0; r < 10; r++) {
      const row = Math.floor(rnd() * n);
      const cl = l.cl[2 * n + row]!;
      if (cl <= 0 || l.sol.slice(row * n, row * n + n).includes('0')) continue;
      const val = new Int8Array(N);
      let perm: number[] = [];
      for (let t2 = 0; t2 < 200; t2++) {
        perm = Array.from({ length: n }, (_, k) => k + 1);
        for (let k = n - 1; k > 0; k--) {
          const j = Math.floor(rnd() * (k + 1));
          [perm[k], perm[j]] = [perm[j]!, perm[k]!];
        }
        if (visibleCount(perm) !== cl) break;
      }
      if (visibleCount(perm) === cl) continue;
      for (let c = 0; c < n; c++) val[row * n + c] = perm[c]!;
      clueTrials++;
      if (errorCells(p, val).clues.has(2 * n + row)) clueDetected++;
    }
    if (process.env.AUDIT_TIME) console.error(id, '// 不等号に 反する', Date.now() % 100000);
    // 不等号に 反する 並びは 赤に なる
    for (const [a1, b1] of l.ineq.slice(0, 4)) {
      const val = new Int8Array(N);
      val[a1] = 2;
      val[b1] = 1;
      ineqTrials++;
      const e = errorCells(p, val);
      if (e.cells.has(a1) && e.cells.has(b1)) ineqDetected++;
    }
  });
  worldOdds.push(odds);
  // 難しさの 山: 同じ 盤・段の 中では 前の 面より 極端に 下がらず（0.75 倍まで）、どの 面も そのワールドの 最終面の 1.25 倍を こえない（途中に 山を つくらない）
  const hs = w.levels.map((l) => hardOf(l));
  hs.forEach((h, k) => {
    const l = w.levels[k]!;
    const pl2 = w.levels[k - 1];
    if (pl2 && pl2.n === l.n && pl2.tier === l.tier) ok(h >= hs[k - 1]! * 0.75, `${l.id} 難しさが 前の 面より 下がった（${hs[k - 1]!.toFixed(1)} → ${h.toFixed(1)}）`);
    ok(h <= hs[hs.length - 1]! * 1.25, `${l.id} 難しさが 最終面を こえる 山（${h.toFixed(1)} > 最終面 ${hs[hs.length - 1]!.toFixed(1)} × 1.25）`);
  });
  hardRows.push(`W${wi + 1}: ${hs.map((h) => h.toFixed(1)).join(' ')}`);
  tbl.push([`W${wi + 1} ${WORLD_TEXT[wi]!.name}`, w.levels.map((l) => l.n).join(','), w.levels.map((l) => l.tier).join(','), w.levels.map((l) => `${l.cl.filter((x) => x > 0).length}+${[...l.givens].filter((c) => c !== '0').length}+${l.ineq.length}`).join(' ')]);
});

// でたらめ成功率: ワールド順に 下がる（5 面の 平均 = 常用対数の 平均 が 上がる）
const meanLog = worldOdds.map((o) => o.reduce((x, y) => x + y, 0) / o.length);
for (let i = 1; i < meanLog.length; i++) ok(meanLog[i]! > meanLog[i - 1]!, `でたらめ成功率が W${i} → W${i + 1} で 下がらない（${meanLog[i - 1]!.toFixed(2)} → ${meanLog[i]!.toFixed(2)}）`);
ok(falseAlarm === 0, `正しい 途中の 状態で 赤が 出た ${falseAlarm} 回`);
ok(dupDetected === dupTrials, `かぶりを 赤に できない ${dupTrials - dupDetected}`);
ok(clueDetected === clueTrials, `見える数の 矛盾を 赤に できない ${clueTrials - clueDetected}`);
ok(ineqDetected === ineqTrials, `不等号の 矛盾を 赤に できない ${ineqTrials - ineqDetected}`);
ok(fallback === 0, `手筋で 進めず 正解から 教えた ヒント ${fallback} 回`);
ok(longText === 0, `ヒントの 文が 長すぎる ${longText} 回`);
ok(total === 40, `面の 数 ${total}`);

console.log('ワールド | 盤 | 段 | 手がかり（数字+置き+不等号）');
for (const r of tbl) console.log(r.join(' | '));
console.log('難しさ（重みつきの 手筋の 回数。山なりに 上がる）:');
for (const r of hardRows) console.log('  ' + r);
console.log('段別の 面数:', JSON.stringify(tierCount));
console.log('でたらめ成功率（1 / 10^x の x, 5 面の 平均）:', meanLog.map((x) => x.toFixed(2)).join(' → '));
console.log(`ヒント完走 最大 ${hintMax} 回 / 途中 ${partialRuns} 回・まちがいの あと ${mistakeRuns} 回 / 手筋で 進めず ${fallback} / 偽の 赤 ${falseAlarm}/${falseTrials} / かぶり検出 ${dupDetected}/${dupTrials} / 見える数 検出 ${clueDetected}/${clueTrials} / 不等号 検出 ${ineqDetected}/${ineqTrials}`);
if (fails.length) {
  console.log(`\n失敗 ${fails.length} 件`);
  for (const f of fails.slice(0, 40)) console.log(' ×', f);
  process.exit(1);
}
console.log('\nすべて OK');
