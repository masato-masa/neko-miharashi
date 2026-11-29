// ねこのみはらし（スカイスクレイパー / 高層ビル系）の 論理。実装 A: 手筋ごとの 推論 + 深さ優先。
// 実装 B（行ごとの ビット列挙）は scripts/audit.ts にある。2 つが 解の数・解・でたらめ成功率で 一致することを 毎回 確かめる。
//
// 盤 n×n。各マスに 高さ 1..n の ねこタワーを 置く（かべマスには 置けない）。
//   ルール 1: 同じ 行・同じ 列に おなじ 高さは 1 つだけ（かべの ある 行・列は 高さが 足りなくて よい）
//   ルール 2: 盤の まわりの 数字 = その 向きから 見える 猫の 数。低い タワーは 手前の 高い タワーに かくれる
//   ルール 3（ワールドで ふえる）: ななめ（対角）も 1 回ずつ / 最初から 置かれた 高さ / 不等号（小さい ほうが 低い）/ かべ
// 状態: val[c] = 0（空）か 置いた 高さ。メモは UI の 側が 持つ。

export interface LevelDef {
  id: string; // '1-1'
  n: number;
  sol: string; // 行ごとに n 文字、'1'..'n'。かべは '0'
  cl: number[]; // 見える数 4n 個（0 = なし）: 上 n・下 n・左 n・右 n
  givens: string; // n*n 文字。最初から 置かれた 高さ（'0' = なし）
  diag: boolean; // ななめも 1 回ずつ
  ineq: [number, number][]; // [a, b]: マス a は マス b より 低い（たて・よこに 隣りあう 2 マス）
  tier: number; // 論理だけで 解ける 最小の 段（1..4）
}

export type RuleId = 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10;
export const RULE_TIER: Record<RuleId, number> = { 1: 1, 2: 1, 3: 1, 4: 1, 5: 1, 6: 2, 7: 2, 8: 2, 9: 3, 10: 4 };
export const RULE_NAME: Record<RuleId | 0, string> = {
  0: '答えから 1 マス',
  1: 'いちばん 高いのが 手前',
  2: 'かいだん',
  3: 'かぶらない',
  4: 'ここだけ',
  5: '高すぎ NG',
  6: 'ふたつで ちょうど',
  7: 'ななめも ひとつずつ',
  8: 'ふとうごう',
  9: 'ならびを しらべる',
  10: 'ためしてみる',
};
export const MAX_TIER = 4;

export const WORLD_TEXT: { name: string; teach: string; teach2?: { at: number; text: string } }[] = [
  { name: 'まどべの 1', teach: '見える数 1 ＝ いちばん 高い タワーが 手前にある' },
  { name: 'かいだん', teach: '見える数が 盤の 大きさと おなじ ＝ 手前から 1, 2, 3… と 高くなる', teach2: { at: 3, text: '見える数が 小さいほど、手前に 高い タワーは おけない' } },
  { name: 'ふたつで ちょうど', teach: '向かいあう 2 つの 数を たして 盤の 大きさ + 1 なら、いちばん 高いのは その 間の きまった 場所' },
  { name: 'ならびを しらべる', teach: '1 行・1 列の ならびを ぜんぶ 思いうかべて、見える数と あわない 並びを 消そう' },
  { name: '最初から 置いてある', teach: '置かれた 高さは 動かせない。そこから 行・列の ならびを しぼりこもう' },
  { name: 'ななめも 1 回ずつ', teach: 'ななめの 2 本にも、おなじ 高さは 1 つだけ' },
  { name: 'かべの ある 街', teach: '黒い かべには 置けない。かべの ある 行・列は 高さが 1 つ 足りない' },
  { name: 'ふとうごう', teach: '三角の しるし（＜ ＞）は とがった ほうが 低い タワー。見える数と あわせて とこう' },
];

// ---- 盤の 下ごしらえ ----
export interface Line {
  kind: 'row' | 'col';
  idx: number;
  cells: number[]; // 昇順（行は 左→右、列は 上→下）
  c0: number; // 先頭がわ（左 / 上）の 見える数
  c1: number; // 末尾がわ（右 / 下）の 見える数
  i0: number; // cl の 添字
  i1: number;
  free: boolean; // かべが ない（置く 高さが ちょうど 1..n）
  rel: number[]; // k 番目と k-1 番目の 不等号: 0 なし / 1 前 < 後 / 2 前 > 後
}
export interface Puz {
  n: number;
  N: number;
  wall: Uint8Array;
  given: Uint8Array;
  lines: Line[];
  diagCells: number[][]; // ななめ 2 本（diag の ときだけ）
  ineq: [number, number][];
  diag: boolean;
  cl: number[];
}

export function puzOf(def: LevelDef): Puz {
  const n = def.n;
  const N = n * n;
  const wall = new Uint8Array(N);
  const given = new Uint8Array(N);
  for (let i = 0; i < N; i++) {
    if (def.sol[i] === '0') wall[i] = 1;
    given[i] = Number(def.givens[i] ?? '0');
  }
  const ineq = def.ineq.map((x) => [x[0], x[1]] as [number, number]);
  const lines: Line[] = [];
  for (let r = 0; r < n; r++) lines.push(mkLine('row', r, Array.from({ length: n }, (_, k) => r * n + k), def.cl[2 * n + r]!, def.cl[3 * n + r]!, 2 * n + r, 3 * n + r, wall, ineq));
  for (let c = 0; c < n; c++) lines.push(mkLine('col', c, Array.from({ length: n }, (_, k) => k * n + c), def.cl[c]!, def.cl[n + c]!, c, n + c, wall, ineq));
  const diagCells = def.diag ? [Array.from({ length: n }, (_, i) => i * n + i), Array.from({ length: n }, (_, i) => i * n + (n - 1 - i))] : [];
  return { n, N, wall, given, lines, diagCells, ineq, diag: def.diag, cl: def.cl, };
}
function mkLine(kind: 'row' | 'col', idx: number, cells: number[], c0: number, c1: number, i0: number, i1: number, wall: Uint8Array, ineq: [number, number][]): Line {
  const rel = cells.map((c, k) => {
    if (k === 0) return 0;
    const prev = cells[k - 1]!;
    for (const [a, b] of ineq) {
      if (a === prev && b === c) return 1;
      if (a === c && b === prev) return 2;
    }
    return 0;
  });
  return { kind, idx, cells, c0, c1, i0, i1, free: cells.every((c) => !wall[c]), rel };
}

// ---- 小道具 ----
const bit = (v: number): number => 1 << v;
const pc = (x: number): number => {
  let c = 0;
  while (x) {
    x &= x - 1;
    c++;
  }
  return c;
};
const hiBit = (x: number): number => 31 - Math.clz32(x);
const loBit = (x: number): number => 31 - Math.clz32(x & -x);
const fullMask = (n: number): number => (1 << (n + 1)) - 2;
const bitsOf = (x: number): number[] => {
  const o: number[] = [];
  while (x) {
    o.push(loBit(x));
    x &= x - 1;
  }
  return o;
};

/** 見える 数: 先頭から 見て、それまでの どれより 高い タワーの 数（0 = かべ / 空は とばす） */
export function visibleCount(vals: ArrayLike<number>): number {
  let m = 0;
  let c = 0;
  for (let i = 0; i < vals.length; i++) {
    const v = vals[i]!;
    if (v > m) {
      m = v;
      c++;
    }
  }
  return c;
}

export const sideName = (l: Line, end: 0 | 1): string => (l.kind === 'row' ? (end ? 'みぎ' : 'ひだり') : end ? 'した' : 'うえ');
const lineName = (l: Line): string => (l.kind === 'row' ? 'この 行' : 'この 列');

/** 全体の 検算（実装 A 側）: 完成した 盤が すべての 条件を みたすか */
export function validate(p: Puz, vals: ArrayLike<number>): boolean {
  const n = p.n;
  for (let c = 0; c < p.N; c++) {
    const v = vals[c]!;
    if (p.wall[c] ? v !== 0 : v < 1 || v > n) return false;
    if (p.given[c] && v !== p.given[c]) return false;
  }
  for (const l of p.lines) {
    let seen = 0;
    for (const c of l.cells) {
      const v = vals[c]!;
      if (!v) continue;
      if (seen & bit(v)) return false;
      seen |= bit(v);
    }
    const vs = l.cells.map((c) => vals[c]!);
    if (l.c0 > 0 && visibleCount(vs) !== l.c0) return false;
    if (l.c1 > 0 && visibleCount(vs.slice().reverse()) !== l.c1) return false;
  }
  for (const d of p.diagCells) {
    let seen = 0;
    for (const c of d) {
      const v = vals[c]!;
      if (seen & bit(v)) return false;
      seen |= bit(v);
    }
  }
  for (const [a, b] of p.ineq) if (!(vals[a]! < vals[b]!)) return false;
  return true;
}

// ---- 手筋の 推論 ----
export interface Step {
  rule: RuleId;
  elim: [number, number][]; // [マス, 消す 候補の マスク]
  why: number[];
  clues: number[]; // 理由に つかった 見える数（cl の 添字）
  text: string;
}
export type Cand = Uint16Array;

export function initCand(p: Puz, val?: ArrayLike<number>): Cand {
  const f = fullMask(p.n);
  const cand = new Uint16Array(p.N);
  for (let i = 0; i < p.N; i++) {
    if (p.wall[i]) cand[i] = 0;
    else if (p.given[i]) cand[i] = bit(p.given[i]!);
    else if (val && val[i]) cand[i] = bit(val[i]!);
    else cand[i] = f;
  }
  return cand;
}

const rowColPeers = (p: Puz, c: number): number[] => {
  const n = p.n;
  const r = Math.floor(c / n);
  const k = c % n;
  const o: number[] = [];
  for (let i = 0; i < n; i++) {
    if (i !== k) o.push(r * n + i);
    if (i !== r) o.push(i * n + k);
  }
  return o;
};

const CONTRA = 'X' as const;
type Found = Step | null | typeof CONTRA;

function mkStep(rule: RuleId, p: Puz, cand: Cand, pairs: [number, number][], why: number[], text: string, clues: number[] = []): Step | null {
  const elim: [number, number][] = [];
  for (const [c, m] of pairs) {
    const d = cand[c]! & m;
    if (d) elim.push([c, d]);
  }
  return elim.length ? { rule, elim, why, clues, text } : null;
}

const above = (n: number, v: number): number => fullMask(n) & ~((1 << (v + 1)) - 1); // v より 大きい
const below = (v: number): number => ((1 << v) - 1) & ~1; // v より 小さい（bit0 は 使わない）

function enumLine(p: Puz, cand: Cand, l: Line): Uint16Array | null {
  const n = p.n;
  const cells = l.cells;
  const vals = new Array<number>(n).fill(0);
  const union = new Uint16Array(n);
  let found = false;
  const rec = (k: number, used: number, max: number, cnt: number): void => {
    if (k === n) {
      if (l.c0 > 0 && cnt !== l.c0) return;
      if (l.c1 > 0) {
        let m = 0;
        let c = 0;
        for (let i = n - 1; i >= 0; i--) {
          const v = vals[i]!;
          if (v > m) {
            m = v;
            c++;
          }
        }
        if (c !== l.c1) return;
      }
      found = true;
      for (let i = 0; i < n; i++) if (vals[i]) union[i]! |= bit(vals[i]!);
      return;
    }
    const c = cells[k]!;
    if (p.wall[c]) {
      vals[k] = 0;
      rec(k + 1, used, max, cnt);
      return;
    }
    let m = cand[c]! & ~used;
    while (m) {
      const v = loBit(m);
      m &= m - 1;
      if (l.rel[k]) {
        // 前の マスが かべなら 不等号は つかない（かべには つけない）
        const pv = vals[k - 1]!;
        if (pv && (l.rel[k] === 1 ? !(pv < v) : !(pv > v))) continue;
      }
      const nc = v > max ? cnt + 1 : cnt;
      if (l.c0 > 0 && nc > l.c0) continue;
      vals[k] = v;
      rec(k + 1, used | bit(v), v > max ? v : max, nc);
    }
    vals[k] = 0;
  };
  rec(0, 0, 0, 0);
  return found ? union : null;
}

/** 1 つの 手筋の 次の 一手を さがす。矛盾が わかったら CONTRA */
function findRule(rule: RuleId, p: Puz, cand: Cand): Found {
  const n = p.n;
  const N = p.N;
  switch (rule) {
    case 1: {
      for (const l of p.lines) {
        if (!l.free) continue;
        for (const e of [0, 1] as const) {
          if ((e ? l.c1 : l.c0) !== 1) continue;
          const c = e ? l.cells[n - 1]! : l.cells[0]!;
          const s = mkStep(1, p, cand, [[c, fullMask(n) & ~bit(n)]], [c], `${sideName(l, e)}の 数字は 1。いちばん 高い ${n} が 手前に あると 1 つしか 見えない`, [e ? l.i1 : l.i0]);
          if (s) return s;
        }
      }
      return null;
    }
    case 2: {
      for (const l of p.lines) {
        if (!l.free) continue;
        for (const e of [0, 1] as const) {
          if ((e ? l.c1 : l.c0) !== n) continue;
          const pairs: [number, number][] = [];
          for (let k = 0; k < n; k++) pairs.push([e ? l.cells[n - 1 - k]! : l.cells[k]!, fullMask(n) & ~bit(k + 1)]);
          const s = mkStep(2, p, cand, pairs, l.cells.slice(), `${sideName(l, e)}の 数字は ${n}。ぜんぶ 見えるのは 手前から 1, 2, 3… と 高くなるとき`, [e ? l.i1 : l.i0]);
          if (s) return s;
        }
      }
      return null;
    }
    case 3: {
      for (let c = 0; c < N; c++) {
        const m = cand[c]!;
        if (p.wall[c]) continue;
        if (m === 0) return CONTRA;
        if (m & (m - 1)) continue;
        const pairs: [number, number][] = rowColPeers(p, c).map((q) => [q, m]);
        const s = mkStep(3, p, cand, pairs, [c], `${loBit(m)} が もう あるから、おなじ 行・列には おけない`);
        if (s) return s;
      }
      return null;
    }
    case 4: {
      for (const l of p.lines) {
        if (!l.free) continue;
        for (let v = 1; v <= n; v++) {
          let cnt = 0;
          let at = -1;
          for (const c of l.cells) {
            if (cand[c]! & bit(v)) {
              cnt++;
              at = c;
            }
          }
          if (cnt === 0) return CONTRA;
          if (cnt === 1) {
            const s = mkStep(4, p, cand, [[at, fullMask(n) & ~bit(v)]], l.cells.slice(), `${lineName(l)}で ${v} が 置けるのは ここだけ`);
            if (s) return s;
          }
        }
      }
      return null;
    }
    case 5: {
      for (const l of p.lines) {
        if (!l.free) continue;
        for (const e of [0, 1] as const) {
          const c = e ? l.c1 : l.c0;
          if (c <= 1 || c >= n) continue;
          for (let k = 0; k < n; k++) {
            const mx = n - c + 1 + k;
            if (mx >= n) break;
            const cell = e ? l.cells[n - 1 - k]! : l.cells[k]!;
            const s = mkStep(5, p, cand, [[cell, above(n, mx)]], [cell], `${sideName(l, e)}の 数字は ${c}。手前から ${k + 1} つ目が ${mx} より 高いと、${c} つに とどかない`, [e ? l.i1 : l.i0]);
            if (s) return s;
          }
        }
      }
      return null;
    }
    case 6: {
      for (const l of p.lines) {
        if (!l.free || l.c0 <= 0 || l.c1 <= 0 || l.c0 + l.c1 !== n + 1) continue;
        const pos = l.c0 - 1;
        const pairs: [number, number][] = [[l.cells[pos]!, fullMask(n) & ~bit(n)]];
        for (let k = 0; k < n; k++) if (k !== pos) pairs.push([l.cells[k]!, bit(n)]);
        for (let k = 0; k < pos; k++) pairs.push([l.cells[k]!, below(k + 1)]);
        for (let j = 0; j < n - 1 - pos; j++) pairs.push([l.cells[n - 1 - j]!, below(j + 1)]);
        const s = mkStep(6, p, cand, pairs, l.cells.slice(), `${l.c0} + ${l.c1} ＝ ${n + 1}。いちばん 高い ${n} は ${sideName(l, 0)}から ${l.c0} つ目`, [l.i0, l.i1]);
        if (s) return s;
      }
      return null;
    }
    case 7: {
      for (const d of p.diagCells) {
        for (const c of d) {
          const m = cand[c]!;
          if (m && !(m & (m - 1))) {
            const s = mkStep(7, p, cand, d.filter((q) => q !== c).map((q) => [q, m] as [number, number]), [c], 'ななめにも おなじ 高さは 1 つだけ');
            if (s) return s;
          }
        }
        for (let v = 1; v <= n; v++) {
          let cnt = 0;
          let at = -1;
          for (const c of d) {
            if (cand[c]! & bit(v)) {
              cnt++;
              at = c;
            }
          }
          if (cnt === 0) return CONTRA;
          if (cnt === 1) {
            const s = mkStep(7, p, cand, [[at, fullMask(n) & ~bit(v)]], d.slice(), `ななめで ${v} が 置けるのは ここだけ`);
            if (s) return s;
          }
        }
      }
      return null;
    }
    case 8: {
      for (const [a, b] of p.ineq) {
        if (!cand[a] || !cand[b]) return CONTRA;
        const ha = hiBit(cand[b]!);
        const sa = mkStep(8, p, cand, [[a, fullMask(n) & ~((1 << ha) - 1)]], [b], '三角の とがった 側は、ひらいた 側より 低い');
        if (sa) return sa;
        const sb = mkStep(8, p, cand, [[b, fullMask(n) & ((1 << (loBit(cand[a]!) + 1)) - 1)]], [a], '三角の ひらいた 側は、とがった 側より 高い');
        if (sb) return sb;
      }
      return null;
    }
    case 9: {
      for (const l of p.lines) {
        const u = enumLine(p, cand, l);
        if (!u) return CONTRA;
        const pairs: [number, number][] = [];
        for (let k = 0; k < n; k++) if (!p.wall[l.cells[k]!]) pairs.push([l.cells[k]!, fullMask(n) & ~u[k]!]);
        const s = mkStep(9, p, cand, pairs, l.cells.slice(), '', [...(l.c0 > 0 ? [l.i0] : []), ...(l.c1 > 0 ? [l.i1] : [])]);
        if (s) {
          const [c, m] = s.elim[0]!;
          s.text = `${lineName(l)}の 数字に あう ならびを ぜんぶ 調べると、${loBit(m)} は ここに 来ない`;
          void c;
          return s;
        }
      }
      return null;
    }
    case 10: {
      const order: number[] = [];
      for (let c = 0; c < N; c++) if (!p.wall[c] && pc(cand[c]!) > 1) order.push(c);
      order.sort((a, b) => pc(cand[a]!) - pc(cand[b]!) || a - b);
      for (const c of order) {
        for (const v of bitsOf(cand[c]!)) {
          const sim = cand.slice();
          sim[c] = bit(v);
          if (propagate(p, sim, 3).contra) {
            const s = mkStep(10, p, cand, [[c, bit(v)]], [c], `もし ここを ${v} に すると、つじつまが あわなくなる`);
            if (s) return s;
          }
        }
      }
      return null;
    }
  }
}

export const RULE_ORDER: RuleId[] = [3, 4, 1, 2, 5, 6, 7, 8, 9, 10];

export function findStep(p: Puz, cand: Cand, maxTier: number, disabled?: ReadonlySet<number>): Found {
  for (const r of RULE_ORDER) {
    if (RULE_TIER[r] > maxTier || disabled?.has(r)) continue;
    if (r === 7 && !p.diag) continue;
    if (r === 8 && !p.ineq.length) continue;
    const f = findRule(r, p, cand);
    if (f) return f;
  }
  return null;
}

export const applyStep = (cand: Cand, s: Step): void => {
  for (const [c, m] of s.elim) cand[c]! &= ~m;
};

export function propagate(p: Puz, cand: Cand, maxTier: number, disabled?: ReadonlySet<number>, trace?: Step[], onStep?: (s: Step) => boolean): { contra: boolean; used: Record<number, number> } {
  const used: Record<number, number> = {};
  for (let guard = 0; guard < 5000; guard++) {
    const f = findStep(p, cand, maxTier, disabled);
    if (f === null) break;
    if (f === CONTRA) return { contra: true, used };
    applyStep(cand, f);
    used[f.rule] = (used[f.rule] ?? 0) + 1;
    trace?.push(f);
    if (onStep && onStep(f)) break;
  }
  for (let c = 0; c < p.N; c++) if (!p.wall[c] && cand[c] === 0) return { contra: true, used };
  return { contra: false, used };
}

const decided = (p: Puz, cand: Cand): boolean => {
  for (let c = 0; c < p.N; c++) if (!p.wall[c] && pc(cand[c]!) !== 1) return false;
  return true;
};
export const valsOf = (p: Puz, cand: Cand): number[] => Array.from(cand, (m, c) => (p.wall[c] ? 0 : m ? loBit(m) : 0));

/** 手筋だけで（段 maxTier まで）最後まで 解けるか。used は 手筋ごとの 使った 回数 */
export function humanSolve(p: Puz, maxTier: number, disabled?: ReadonlySet<number>): { solved: boolean; used: Record<number, number> } {
  const cand = initCand(p);
  const r = propagate(p, cand, maxTier, disabled);
  return { solved: !r.contra && decided(p, cand) && validate(p, valsOf(p, cand)), used: r.used };
}
export function tierOf(p: Puz): number {
  for (let t = 1; t <= MAX_TIER; t++) if (humanSolve(p, t).solved) return t;
  return MAX_TIER + 1;
}

/** 解を すべて（limit まで）。実装 A: 段 3 までの 伝播 + 深さ優先（最小 候補の マスで 分岐）。 */
export function solveAll(p: Puz, limit = 2): string[] {
  const sols: string[] = [];
  const rec = (cand: Cand): void => {
    if (sols.length >= limit) return;
    if (propagate(p, cand, 3).contra) return;
    let best = -1;
    let bp = 99;
    for (let c = 0; c < p.N; c++) {
      if (p.wall[c]) continue;
      const k = pc(cand[c]!);
      if (k > 1 && k < bp) {
        bp = k;
        best = c;
      }
    }
    if (best < 0) {
      const v = valsOf(p, cand);
      if (validate(p, v)) sols.push(v.join(''));
      return;
    }
    for (const v of bitsOf(cand[best]!)) {
      const nx = cand.slice();
      nx[best] = bit(v);
      rec(nx);
    }
  };
  rec(initCand(p));
  return sols;
}

// ---- まちがい検出 ----
export interface Errs {
  cells: Set<number>;
  clues: Set<number>; // cl の 添字
}
/** ルールに 反している マス・見える数を 返す。正解に 向かう 途中の 状態では 何も 出さない（偽の 赤は 出さない） */
export function errorCells(p: Puz, val: ArrayLike<number>): Errs {
  const n = p.n;
  const cells = new Set<number>();
  const clues = new Set<number>();
  const dup = (list: number[]): void => {
    const at = new Map<number, number[]>();
    for (const c of list) {
      const v = val[c]!;
      if (!v) continue;
      const a = at.get(v) ?? [];
      a.push(c);
      at.set(v, a);
    }
    for (const a of at.values()) if (a.length > 1) for (const c of a) cells.add(c);
  };
  for (const l of p.lines) {
    dup(l.cells);
    for (const e of [0, 1] as const) {
      const clue = e ? l.c1 : l.c0;
      if (clue <= 0) continue;
      let m = 0;
      let cnt = 0;
      let stopped = false;
      let bad = false;
      for (let k = 0; k < n; k++) {
        const c = e ? l.cells[n - 1 - k]! : l.cells[k]!;
        if (p.wall[c]) continue;
        const v = val[c]!;
        if (!v) {
          stopped = true;
          break;
        }
        if (v > m) {
          m = v;
          cnt++;
          if (cnt > clue) {
            bad = true;
            break;
          }
        }
        if (v === n && l.free) {
          if (cnt !== clue) bad = true;
          stopped = true;
          break;
        }
      }
      if (!bad && !stopped && cnt !== clue) bad = true;
      if (bad) clues.add(e ? l.i1 : l.i0);
    }
  }
  for (const d of p.diagCells) dup(d);
  for (const [a, b] of p.ineq) if (val[a] && val[b] && !(val[a]! < val[b]!)) {
    cells.add(a);
    cells.add(b);
  }
  return { cells, clues };
}

export const isSolved = (p: Puz, val: ArrayLike<number>): boolean => {
  for (let c = 0; c < p.N; c++) if (!p.wall[c] && !val[c]) return false;
  return validate(p, val);
};

// ---- ヒント ----
export type Hint =
  | { kind: 'done' }
  | { kind: 'mistake'; cells: number[]; clues: number[]; text: string }
  | { kind: 'move'; cell: number; v: number; rule: RuleId | 0; name: string; text: string; why: number[]; clues: number[] };

/** 次の 1 手。まちがいが あれば 先に そこを しめす。なければ、いちばん かんたんな 手筋で 決まる マスを しめす。 */
export function hintFor(p: Puz, val: ArrayLike<number>, sol: string): Hint {
  if (isSolved(p, val)) return { kind: 'done' };
  const er = errorCells(p, val);
  if (er.cells.size || er.clues.size) {
    return {
      kind: 'mistake',
      cells: [...er.cells],
      clues: [...er.clues],
      text: er.cells.size ? 'おなじ 高さが かぶってるよ（赤い マス）。まちがいを 先に なおそう' : '見える数と あわない 行・列が あるよ（赤い 数字）。まちがいを 先に なおそう',
    };
  }
  const wrong: number[] = [];
  for (let c = 0; c < p.N; c++) if (val[c] && val[c] !== Number(sol[c])) wrong.push(c);
  if (wrong.length) return { kind: 'mistake', cells: wrong, clues: [], text: 'ちがう 高さが 入ってるよ。まだ 赤くは ならないけど、これを 見なおそう' };
  const cand = initCand(p, val);
  const trace: Step[] = [];
  let target = -1;
  propagate(p, cand, MAX_TIER, undefined, trace, () => {
    for (let c = 0; c < p.N; c++) if (!p.wall[c] && !val[c] && !p.given[c] && pc(cand[c]!) === 1) {
      target = c;
      return true;
    }
    return false;
  });
  if (target >= 0) {
    const v = loBit(cand[target]!);
    const rel = trace.filter((s) => s.elim.some(([c]) => c === target));
    const pickFrom = rel.length ? rel : trace;
    let best = pickFrom[pickFrom.length - 1]!;
    for (const s of pickFrom) if (RULE_TIER[s.rule] >= RULE_TIER[best.rule]) best = s;
    return { kind: 'move', cell: target, v, rule: best.rule, name: RULE_NAME[best.rule], text: `${best.text}。ここは ${v}`, why: best.why.filter((c) => c !== target), clues: best.clues };
  }
  for (let c = 0; c < p.N; c++) if (!p.wall[c] && !val[c]) return { kind: 'move', cell: c, v: Number(sol[c]), rule: 0, name: RULE_NAME[0], text: `ここは ${sol[c]}`, why: [], clues: [] };
  return { kind: 'done' };
}

// ---- でたらめ成功率 ----
/** 行ごとに 置ける 高さを でたらめに ならべる とき（行の かぶりは ない）、正解に なる 確率の 常用対数の 符号を 変えた もの = log10(場合の 数) */
export function randomLog10(p: Puz): number {
  const n = p.n;
  let s = 0;
  for (let r = 0; r < n; r++) {
    let empty = 0;
    let g = 0;
    for (let c = 0; c < n; c++) {
      const i = r * n + c;
      if (p.wall[i]) continue;
      if (p.given[i]) g++;
      else empty++;
    }
    const avail = n - g;
    for (let k = 0; k < empty; k++) s += Math.log10(avail - k);
  }
  return s;
}
