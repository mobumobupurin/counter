// エントリーポイント：読み込み・画面遷移（ハッシュルーティング）
import * as S from './store.js';
import { todayKey, h } from './util.js';
import { unlockAudioOnFirstGesture } from './feedback.js';
import { closeAllSheets } from './ui.js';
import { setBackImpl } from './nav.js';
import { enableEdgeSwipeBack } from './swipeback.js';
import { renderHome } from './views/home.js';
import { renderReorder } from './views/reorder.js';
import { renderDetail } from './views/detail.js';
import { renderCalendar } from './views/calendar.js';
import { renderStats } from './views/stats.js';
import { renderSettings } from './views/settings.js';
import { renderRandom } from './views/random.js';
import { renderGacha } from './views/gacha.js';
import { renderGachaSetup } from './views/gachaSetup.js';
import { renderGachaBook } from './views/gachaBook.js';
import { renderGachaHistory } from './views/gachaHistory.js';

const app = document.getElementById('app');

// 画面スタック：ホームは常に一番下に残し、スクロール位置を保つ
const pages = []; // {hash, el, ctrl}

function route(hash) {
  const parts = (hash.replace(/^#\/?/, '') || '').split('/').map(decodeURIComponent);
  return { name: parts[0] || 'home', arg: parts[1] };
}

function mount(hash, animate, direct = false) {
  const { name, arg } = route(hash);
  const el = h(`<div class="screen" data-screen="${name}"></div>`);
  app.appendChild(el);
  let ctrl = {};
  try {
    if (name === 'home') ctrl = renderHome(el, go);
    else if (name === 'reorder') ctrl = renderReorder(el, go);
    else if (name === 'detail') ctrl = renderDetail(el, go, arg);
    else if (name === 'calendar') ctrl = renderCalendar(el, go, arg);
    else if (name === 'stats') ctrl = renderStats(el, go, arg);
    else if (name === 'settings') ctrl = renderSettings(el, go);
    else if (name === 'random') ctrl = renderRandom(el, go, arg);
    else if (name === 'gacha') ctrl = renderGacha(el, go);
    else if (name === 'gacha-setup') ctrl = renderGachaSetup(el, go);
    else if (name === 'gacha-book') ctrl = renderGachaBook(el, go);
    else if (name === 'gacha-feed') ctrl = renderRandom(el, go, arg, { ownedOnly: true });
    else if (name === 'gacha-history') ctrl = renderGachaHistory(el, go);
    else ctrl = renderHome(el, go);
  } catch (e) {
    console.error(e);
    el.innerHTML = '<div class="page"><div class="empty"><p class="empty-title">画面を表示できませんでした</p><button class="primary-btn" onclick="location.hash=\'#/\'">ホームへ</button></div></div>';
  }
  if (animate) el.classList.add('enter');
  pages.push({ hash, el, ctrl: ctrl || {}, direct });
}

function unmount(p) {
  try {
    p.ctrl.destroy?.();
  } catch (e) {
    console.error(e);
  }
  p.el.classList.add('leave');
  setTimeout(() => p.el.remove(), 260);
}

// ガチャモードの下タブ（タブどうしの切り替えは画面を積まず、入れ替える）
const GACHA_TABS = ['gacha', 'gacha-book', 'gacha-feed', 'gacha-history'];
const isTab = (hash) => GACHA_TABS.includes(route(hash).name);

function sync() {
  closeAllSheets();
  const wasInApp = inAppNav;
  inAppNav = false;
  const hash = location.hash || '#/';
  const norm = hash === '#' ? '#/' : hash;
  const idx = pages.findIndex((p) => p.hash === norm);
  const top = pages[pages.length - 1];
  if (isTab(norm) && top && isTab(top.hash) && top.hash !== norm) {
    // タブ切り替え：今のタブ画面を外して、新しいタブをアニメーションなしで出す
    let direct = false;
    while (pages.length && isTab(pages[pages.length - 1].hash)) {
      const p = pages.pop();
      direct = direct || p.direct;
      try {
        p.ctrl.destroy?.();
      } catch (e) {
        console.error(e);
      }
      p.el.remove();
    }
    mount(norm, false, direct);
  } else if (idx >= 0) {
    // 戻る：上に積まれた画面を外す
    while (pages.length - 1 > idx) unmount(pages.pop());
    pages[idx].ctrl.onShow?.();
  } else {
    if (route(norm).name === 'home') {
      while (pages.length) unmount(pages.pop());
      mount('#/', false);
    } else {
      // 直接URLで開いた・再読み込みしたときもホームを下に置く（このときは履歴に戻り先がない）
      const direct = !pages.length || !wasInApp;
      if (!pages.length) mount('#/', false);
      mount(norm, true, direct);
    }
  }
  updateVisibility();
}

function updateVisibility() {
  pages.forEach((p, i) => {
    p.el.classList.toggle('covered', i < pages.length - 1);
    p.el.inert = i < pages.length - 1;
  });
}

let inAppNav = false; // アプリ内のボタンで進んだか（ブラウザの履歴に戻り先があるか）
export function go(hash) {
  if (location.hash === hash) return;
  inAppNav = true;
  location.hash = hash;
}

/** 戻る：履歴に戻り先があれば戻る。なければ（直接開いた画面など）下の画面へ置き換えで戻る */
function back() {
  const top = pages[pages.length - 1];
  if (!top || pages.length < 2) return;
  if (top.direct) location.replace(pages[pages.length - 2].hash);
  else history.back();
}
setBackImpl(back);

function applyTheme() {
  const st = S.settings();
  document.documentElement.dataset.theme = st.theme;
  document.documentElement.dataset.skin = st.skin;
  // ステータスバー等の色
  for (const m of document.querySelectorAll('meta[name="theme-color"]')) {
    if (st.skin === 'night') m.setAttribute('content', '#12070e');
    else m.setAttribute('content', m.media.includes('dark') ? '#0b0b0e' : '#f2f2f7');
  }
}

async function start() {
  try {
    await S.load();
  } catch (e) {
    console.error(e);
    app.innerHTML = '<div class="page"><div class="empty"><p class="empty-title">データを読み込めませんでした</p><p>プライベートブラウズでは保存できない場合があります。</p></div></div>';
    return;
  }
  applyTheme();
  S.subscribe((ev) => {
    if (ev.type === 'settings' && (ev.key === 'theme' || ev.key === 'skin')) applyTheme();
  });
  await S.preloadImages();
  unlockAudioOnFirstGesture();
  window.addEventListener('hashchange', sync);

  // 日付が変わったら（選択日が「今日」だった場合）自動で今日に追従
  let lastToday = todayKey();
  const checkDate = () => {
    const t = todayKey();
    if (t !== lastToday) {
      if (S.selectedDay() === lastToday) S.setSelectedDay(t);
      lastToday = t;
    }
  };
  document.addEventListener('visibilitychange', () => !document.hidden && checkDate());
  setInterval(checkDate, 60 * 1000);

  // iOS：キーボードや写真の選択から戻ったあと、画面全体がずれたまま戻らないことがあるので元に戻す
  const resetViewport = () => {
    const active = document.activeElement;
    const typing = active && (active.tagName === 'INPUT' || active.tagName === 'TEXTAREA') && active.type !== 'file';
    if (typing) return; // 入力中はキーボードの位置合わせを邪魔しない
    if (window.scrollY || window.scrollX || document.documentElement.scrollTop || document.body.scrollTop) {
      window.scrollTo(0, 0);
      document.documentElement.scrollTop = 0;
      document.body.scrollTop = 0;
    }
  };
  const resetSoon = () => setTimeout(resetViewport, 80);
  document.addEventListener('focusout', resetSoon);
  document.addEventListener('change', resetSoon, true); // ファイル選択の完了など
  document.addEventListener('visibilitychange', () => !document.hidden && resetSoon());
  window.visualViewport?.addEventListener('resize', resetSoon);
  window.addEventListener('scroll', () => {
    // 本来ページ自体はスクロールしない作りなので、入力中以外にずれたら戻す
    if (!document.querySelector('input:focus, textarea:focus')) resetSoon();
  });

  // 記録が消されにくいよう永続ストレージを要求
  navigator.storage?.persist?.().catch(() => {});

  sync();
  document.getElementById('boot')?.remove();
  enableEdgeSwipeBack(app, () => pages.length >= 2, () => back());
}

start();

const hadController = !!navigator.serviceWorker?.controller;
if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost')) {
  // sw.js 自体もHTTPキャッシュを使わずに確認し、更新があれば新しい版に切り替えて読み直す
  navigator.serviceWorker
    .register('./sw.js', { updateViaCache: 'none' })
    .then((reg) => {
      reg.update().catch(() => {});
      document.addEventListener('visibilitychange', () => !document.hidden && reg.update().catch(() => {}));
    })
    .catch(() => {});
  let reloaded = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    // 初回インストール時は読み直さない。更新で切り替わったときだけ、編集中でなければ読み直す
    if (reloaded || !hadController) return;
    if (document.querySelector('.sheet-root, .dialog-root, .viewer')) return;
    reloaded = true;
    location.reload();
  });
}
