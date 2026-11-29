import { humanSolve, puzOf, type LevelDef } from '../src/logic.ts';

// 難しさの めやす（build-levels と audit が 共有）。
// 人が 手筋で 解くとき、やさしい 手筋から 順に 使う（logic.ts の RULE_ORDER）。
// 「やさしい 手筋が 尽きて 重い 手筋に たよった 回数」ほど つまずく。重みで 足すだけ（条件では 縛らない）。
const W: Record<number, number> = { 1: 0.2, 2: 0.2, 3: 0.05, 4: 0.3, 5: 0.5, 6: 1, 7: 1, 8: 1, 9: 1, 10: 4 };
export function hardOf(def: LevelDef): number {
  const hs = humanSolve(puzOf(def), def.tier || 4);
  let s = 0;
  for (const [r, c] of Object.entries(hs.used)) s += (W[Number(r)] ?? 1) * c;
  return s;
}
