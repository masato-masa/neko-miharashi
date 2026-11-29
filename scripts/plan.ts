import type { RuleId } from '../src/logic.ts';

// 面の 設計図（build-levels と audit が 共有）
export interface Plan {
  sizes: number[];
  tiers: number[];
  need: Record<number, RuleId>; // 面（0 始まり）→ その 面で 使わないと 解けない 手筋
  dens: number[]; // 手がかりの 量（= 手がかり数 / 4n）の めやす。この 値まで 抜く（これ以上 抜けない 場合は そこで 止まる）
  diag?: boolean;
  walls?: number[]; // 面ごとの かべの 数
  givens?: number; // 最初から 置く 数（抜く 前の 数）
  minGivens?: number;
  ineq?: boolean;
}
export const PLAN: Plan[] = [
  { sizes: [4, 4, 4, 4, 4], tiers: [1, 1, 1, 1, 1], need: { 0: 1 }, dens: [0.95, 0.85, 0.75, 0.65, 0.55] },
  { sizes: [4, 4, 4, 5, 5], tiers: [1, 1, 1, 1, 1], need: { 0: 2, 3: 5 }, dens: [0.95, 0.85, 0.75, 0.95, 0.85] },
  { sizes: [5, 5, 5, 5, 5], tiers: [2, 2, 2, 2, 2], need: { 0: 6 }, dens: [0.9, 0.8, 0.7, 0.62, 0.55] },
  { sizes: [5, 5, 5, 6, 6], tiers: [3, 3, 3, 3, 3], need: { 0: 9 }, dens: [0.85, 0.75, 0.65, 0.7, 0.55] },
  { sizes: [6, 6, 6, 6, 6], tiers: [3, 3, 3, 3, 3], need: { 0: 9 }, dens: [0.8, 0.7, 0.62, 0.55, 0.5], givens: 4, minGivens: 1 },
  { sizes: [6, 6, 6, 6, 6], tiers: [3, 3, 3, 3, 3], need: { 0: 7 }, dens: [0.8, 0.7, 0.62, 0.55, 0.5], diag: true },
  { sizes: [6, 6, 7, 7, 7], tiers: [3, 3, 3, 3, 3], need: { 0: 9 }, dens: [0.8, 0.7, 0.65, 0.57, 0.5], walls: [1, 2, 2, 2, 3] },
  { sizes: [7, 7, 7, 7, 7], tiers: [3, 3, 4, 4, 4], need: { 0: 8 }, dens: [0.8, 0.7, 0.65, 0.57, 0.5], ineq: true },
];
