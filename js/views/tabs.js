// ガチャモードの下タブ（ガチャ／図鑑／見る／履歴）
import { icon } from '../icons.js';
import { haptic } from '../feedback.js';

const TABS = [
  ['gacha', 'ガチャ', 'star'],
  ['gacha-book', '図鑑', 'grid'],
  ['gacha-feed', '見る', 'swipeUp'],
  ['gacha-history', '履歴', 'clock'],
];

/** 下タブのHTML。active = 今のタブのルート名 */
export function tabBarHTML(active) {
  return `<nav class="gacha-tabs" aria-label="ガチャのメニュー">
    ${TABS.map(
      ([name, label, ic]) =>
        `<button class="gtab ${name === active ? 'on' : ''}" data-tab="${name}" ${name === active ? 'aria-current="page"' : ''}>${icon(ic, 22)}<span>${label}</span></button>`
    ).join('')}
  </nav>`;
}

/** タブを押したときの切り替え（履歴を積まないので「戻る」でホームへ戻れる） */
export function bindTabBar(root) {
  root.addEventListener('click', (e) => {
    const b = e.target.closest('.gacha-tabs [data-tab]');
    if (!b) return;
    e.stopPropagation();
    if (b.classList.contains('on')) return;
    haptic();
    location.replace('#/' + b.dataset.tab);
  });
}
