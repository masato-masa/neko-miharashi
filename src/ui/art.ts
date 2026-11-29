// 絵はすべてコード製の SVG（画像ファイルは持たない）。
// 高さは「数字」と「塔の高さ」の 両方で 表す（色だけに 頼らない）。ねこタワー = 耳と 目の ある 塔。

const INK = '#3b2a3c';
export const TOWER_COLOR = ['', '#ffe3b3', '#ffd08a', '#ffbb6e', '#f5a05a', '#e8845a', '#d46a64', '#b8587a'];
const wrap = (body: string, cls = ''): string => `<svg viewBox="0 0 100 100" aria-hidden="true" class="${cls}">${body}</svg>`;

/** 1 マスの ねこタワー（高さ h / 盤 n）。数字は 上、塔は 下から。 */
export function towerBody(h: number, n: number, dim = false): string {
  const H = 16 + (n > 1 ? (26 * (h - 1)) / (n - 1) : 0);
  const y = 94 - H;
  const col = TOWER_COLOR[Math.min(h, 7)]!;
  let floors = '';
  for (let k = 1; k < h; k++) floors += `<path d="M22 ${(y + (H * k) / h).toFixed(1)} h56" stroke="#8a5a3a" stroke-opacity=".38" stroke-width="2.2" />`;
  return (
    `<g opacity="${dim ? 0.45 : 1}">` +
    `<path d="M22 ${y} L25 ${y - 9} L38 ${y} Z M78 ${y} L75 ${y - 9} L62 ${y} Z" fill="${col}" stroke="#7a4a22" stroke-width="2.6" stroke-linejoin="round" />` +
    `<rect x="20" y="${y}" width="60" height="${H}" rx="7" fill="${col}" stroke="#7a4a22" stroke-width="2.8" />${floors}` +
    `<circle cx="38" cy="${y + 7.5}" r="3.2" fill="${INK}" /><circle cx="62" cy="${y + 7.5}" r="3.2" fill="${INK}" />` +
    `</g>`
  );
}
export function towerSvg(h: number, n: number, cls = 'tw-art', dim = false): string {
  return wrap(towerBody(h, n, dim) + `<text x="50" y="41" text-anchor="middle" font-size="42" font-weight="800" fill="${INK}" font-family="system-ui,sans-serif">${h}</text>`, cls);
}
/** かべ（置けない マス） */
export function wallSvg(cls = 'tw-art'): string {
  return wrap(
    `<rect x="6" y="6" width="88" height="88" rx="12" fill="#5b5266" />` +
      `<path d="M6 36 h88 M6 64 h88 M34 6 v30 M66 36 v28 M34 64 v30" stroke="#443c50" stroke-width="3" fill="none" />` +
      `<rect x="6" y="6" width="88" height="88" rx="12" fill="none" stroke="#443c50" stroke-width="3" />`,
    cls,
  );
}

/** 猫の 顔（ひろばの 絵・ヘルプ用） */
function catHead(cx: number, cy: number, r: number, open = true): string {
  const e = r * 0.34;
  const eye = open
    ? `<circle cx="${cx - e}" cy="${cy}" r="${r * 0.12}" fill="${INK}" /><circle cx="${cx + e}" cy="${cy}" r="${r * 0.12}" fill="${INK}" />`
    : `<path d="M${cx - e - r * 0.14} ${cy} q${r * 0.14} ${r * 0.14} ${r * 0.28} 0 M${cx + e - r * 0.14} ${cy} q${r * 0.14} ${r * 0.14} ${r * 0.28} 0" fill="none" stroke="${INK}" stroke-width="${r * 0.08}" stroke-linecap="round" />`;
  return (
    `<path d="M${cx - r} ${cy - r * 0.1} L${cx - r * 0.9} ${cy - r * 1.15} L${cx - r * 0.2} ${cy - r * 0.6} Z M${cx + r} ${cy - r * 0.1} L${cx + r * 0.9} ${cy - r * 1.15} L${cx + r * 0.2} ${cy - r * 0.6} Z" fill="#f2a65a" stroke="#7a4a22" stroke-width="${r * 0.1}" stroke-linejoin="round" />` +
    `<ellipse cx="${cx}" cy="${cy + r * 0.1}" rx="${r}" ry="${r * 0.85}" fill="#f2a65a" stroke="#7a4a22" stroke-width="${r * 0.1}" />` +
    eye +
    `<path d="M${cx - r * 0.1} ${cy + r * 0.28} h${r * 0.2} l${-r * 0.1} ${r * 0.1} z" fill="#f08aa0" />`
  );
}

/** あそびかた用: 窓から 見える 猫。左の 数字 3 ＝ 3 匹 見える（低い 2 は 後ろに かくれる） */
export function demoSvg(): string {
  const hs = [1, 3, 2, 4];
  const w = 24;
  const gap = 6;
  const x0 = 30;
  const base = 78;
  let o = `<rect x="2" y="6" width="150" height="78" rx="10" fill="#e6f1fb" stroke="#b9cde0" stroke-width="2" />`;
  o += `<rect x="2" y="70" width="150" height="14" rx="6" fill="#d4c6a4" />`;
  let seen = 0;
  let mx = 0;
  hs.forEach((h, i) => {
    const x = x0 + i * (w + gap);
    const top = base - h * 13;
    const vis = h > mx;
    if (vis) {
      mx = h;
      seen++;
    }
    o += `<rect x="${x}" y="${top}" width="${w}" height="${h * 13}" rx="4" fill="${TOWER_COLOR[h]}" stroke="#7a4a22" stroke-width="1.6" opacity="${vis ? 1 : 0.55}" />`;
    o += `<text x="${x + w / 2}" y="${base - 3}" text-anchor="middle" font-size="11" font-weight="800" fill="${INK}" font-family="system-ui,sans-serif">${h}</text>`;
    o += vis ? catHead(x + w / 2, top - 7, 8) : `<g opacity=".7">${catHead(x + w / 2, top - 5, 6.5, false)}</g>`;
  });
  o += `<g><rect x="4" y="30" width="20" height="20" rx="6" fill="#fff" stroke="#9179d1" stroke-width="2" /><text x="14" y="45" text-anchor="middle" font-size="15" font-weight="800" fill="#735056" font-family="system-ui,sans-serif">${seen}</text></g>`;
  o += `<path d="M26 40 h6 m-2.5 -3 l3 3 l-3 3" fill="none" stroke="#9179d1" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" />`;
  return `<svg viewBox="0 0 154 90" class="demo" aria-hidden="true">${o}</svg>`;
}

/** アプリアイコン: 窓から のぞく 3 匹の 猫と タワー */
export function iconSvg(): string {
  let o = `<rect width="100" height="100" fill="#f6f5ef" />`;
  o += `<rect x="8" y="12" width="84" height="76" rx="14" fill="#cfe6fa" stroke="#9179d1" stroke-width="5" />`;
  o += `<rect x="8" y="70" width="84" height="18" rx="9" fill="#d4c6a4" />`;
  [[1, 2], [2, 4], [3, 3]].forEach(([i, h], k) => {
    const x = 14 + k * 26;
    const top = 74 - h! * 11;
    o += `<rect x="${x}" y="${top}" width="22" height="${h! * 11}" rx="4" fill="${TOWER_COLOR[h!]}" stroke="#7a4a22" stroke-width="2.2" />`;
    o += catHead(x + 11, top - 6, 9);
    void i;
  });
  return o;
}

/** ホームの 絵: 窓の 外の 街。猫たちが ゆれる（CSS） */
export function heroHtml(): string {
  const hs = [2, 4, 1, 3];
  const w = 56;
  const gap = 8;
  const x0 = 24;
  const base = 252;
  const fh = 36;
  let o = `<rect x="6" y="14" width="288" height="270" rx="26" fill="#cfe6fa" stroke="#9179d1" stroke-width="8" />`;
  o += `<circle cx="236" cy="62" r="22" fill="#fff3c4" />`;
  o += `<path d="M150 14 v270 M6 120 h288" stroke="#9179d1" stroke-width="4" opacity=".35" />`;
  o += `<rect x="6" y="246" width="288" height="38" rx="18" fill="#d4c6a4" />`;
  hs.forEach((h, k) => {
    const x = x0 + k * (w + gap);
    const top = base - h * fh;
    o += `<g class="hero-tw" style="animation-delay:${k * 0.35}s">`;
    o += `<rect x="${x}" y="${top}" width="${w}" height="${h * fh}" rx="8" fill="${TOWER_COLOR[h]}" stroke="#7a4a22" stroke-width="4" />`;
    for (let f = 0; f < h; f++) o += `<rect x="${x + 14}" y="${top + f * fh + 9}" width="${w - 28}" height="${fh - 18}" rx="4" fill="#fff8e6" stroke="#7a4a22" stroke-opacity=".5" stroke-width="2.4" />`;
    o += catHead(x + w / 2, top - 14, 20);
    o += `</g>`;
  });
  return `<div class="hero" role="img" aria-label="窓から 見える ねこタワーの 絵"><svg class="hero-svg" viewBox="0 0 300 300">${o}</svg></div>`;
}
