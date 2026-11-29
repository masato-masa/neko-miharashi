// 遊びかた・設定・開発者メニュー。素の DOM で、開くときに作って body に足し、閉じるときに外す。
import { demoSvg, towerSvg, wallSvg } from './art.ts';
import { isOn, setOn } from './sfx.ts';
import type { Progress } from './storage.ts';

function openSheet(body: string, wire?: (root: HTMLElement, close: () => void) => void): void {
  const overlay = document.createElement('div');
  overlay.className = 'overlay';
  overlay.innerHTML = `<div class="sheet">${body}</div>`;
  document.body.appendChild(overlay);
  const close = (): void => {
    overlay.remove();
    document.removeEventListener('keydown', onKey);
  };
  const onKey = (ev: KeyboardEvent): void => {
    if (ev.key === 'Escape') close();
  };
  document.addEventListener('keydown', onKey);
  overlay.addEventListener('click', (ev) => {
    const t = ev.target as HTMLElement;
    if (t === overlay || t.closest('.sheet-close')) close();
  });
  wire?.(overlay, close);
}

export function openHelpSheet(): void {
  const cell = (svg: string, name: string, how: string): string => `<div class="lg-cell"><span class="lg-pic">${svg}</span><span class="lg-name">${name}</span><span class="lg-how">${how}</span></div>`;
  openSheet(
    `<h2 class="sheet-title">遊びかた</h2>
     <ul class="help-list">
       <li>各 <b>行・列</b>に 高さ 1〜n を <b>1 つずつ</b>。</li>
       <li>まわりの <b>数字</b> ＝ <b>見える 猫の 数</b>。高い タワーが 後ろの 低い タワーを かくす。</li>
       <li>マスを <b>タップ</b> → 下の <b>数字</b> で 高さを いれる。<b>メモ</b> で 候補も 書ける。</li>
     </ul>
     ${demoSvg()}
     <p class="demo-cap">左の 数字 3 ＝ 3 匹 見える（高さ 2 は かくれる）</p>
     <div class="lg-grid">
       ${cell(towerSvg(2, 4, 'lg-svg'), 'タワー', '数字 = 高さ')}
       ${cell(wallSvg('lg-svg'), 'かべ', 'おけない')}
       ${cell('<span class="lg-clue">3</span>', '見える数', '赤は ちがう')}
       ${cell('<span class="lg-lt">＜</span>', '不等号', 'とがった 側が 低い')}
     </div>
     <button class="sheet-btn sheet-close" type="button">とじる</button>`,
  );
}

export function openSettingsSheet(): void {
  openSheet(
    `<h2 class="sheet-title">設定</h2>
     <div class="sheet-row static">
       <span>効果音</span>
       <button class="switch mute-toggle" type="button" role="switch" aria-checked="${isOn()}" aria-label="効果音の入切"></button>
     </div>
     <button class="sheet-btn sheet-close" type="button">とじる</button>`,
    (root) => {
      const t = root.querySelector<HTMLButtonElement>('.mute-toggle')!;
      t.addEventListener('click', () => {
        const next = !isOn();
        setOn(next);
        t.setAttribute('aria-checked', String(next));
      });
    },
  );
}

export function openDevSheet(store: Progress, refresh: () => void): void {
  openSheet(
    `<h2 class="sheet-title">テストツール</h2>
     <p class="dev-note">本番では使わない、動作確認用のボタンです。</p>
     <button class="sheet-row unlock-all" type="button">全ステージ開放</button>
     <button class="sheet-row danger clear-all" type="button">きろくを ぜんぶ けす</button>
     <p class="dev-status"></p>
     <button class="sheet-link sheet-close" type="button">とじる</button>`,
    (root) => {
      const status = root.querySelector<HTMLElement>('.dev-status')!;
      root.querySelector('.unlock-all')!.addEventListener('click', () => {
        store.unlockAll();
        status.textContent = '全ステージを開放しました。';
        refresh();
      });
      root.querySelector('.clear-all')!.addEventListener('click', () => {
        if (!window.confirm('きろくを ぜんぶ けしますか？')) return;
        store.clear();
        status.textContent = 'きろくを消しました。';
        refresh();
      });
    },
  );
}
