// ランダム画面（TikTok風）
//   上へスワイプ … 次のカウンター（ランダム）／ 下へスワイプ … 前に戻る
//   横へスワイプ … 同じカウンターの別の画像
//   ♥ボタン・ダブルタップ … カウント＋1
import { back } from '../nav.js';
import * as S from '../store.js';
import { h, esc, $, $$, fmtCount, fmtYMD, parseDayKey, todayKey, debounce } from '../util.js';
import { icon } from '../icons.js';
import { openSheet, toast, pressAnim, popAnim, placeholderStyle, inkBurst } from '../ui.js';
import { click, haptic } from '../feedback.js';
import { tierBadge } from './gachaSetup.js';
import { tabBarHTML, bindTabBar } from './tabs.js';

// 画面を離れても保持する状態（通常のランダムと、ガチャで当てた画像だけのモードで別々）
const makeKeep = () => ({
  tags: new Set(), // 対象タグ（複数可、空 = すべて）
  tagMode: 'any', // any = どれかを含む / all = すべて含む
  last: null, // 最後に見ていた {cid, img}
});
const keeps = { free: makeKeep(), owned: makeKeep() };
const AHEAD = 3; // 先読みしておく枚数
const MAX_SLIDES = 60; // これを超えたら古いものから捨てる

const rand = (n) => Math.floor(Math.random() * n);

function hintSeen() {
  try {
    return localStorage.getItem('counter.randomHint') === '1';
  } catch {
    return true;
  }
}
function markHintSeen() {
  try {
    localStorage.setItem('counter.randomHint', '1');
  } catch {
    /* noop */
  }
}

/**
 * @param {string} [startCid] 最初に表示するカウンター
 * @param {{ownedOnly?:boolean}} [opt] ownedOnly = ガチャで当てた画像だけを流す
 */
export function renderRandom(root, nav, startCid, opt = {}) {
  const ownedOnly = !!opt.ownedOnly;
  const keep = ownedOnly ? keeps.owned : keeps.free;
  /** このモードで流す画像 */
  const imagesFor = (c) => (ownedOnly ? S.cardsOf(c).filter(S.isOwned) : S.imagesOf(c));
  root.innerHTML = '';
  const el = h(`
    <div class="random-page ${ownedOnly ? 'owned-mode' : ''}">
      <img class="page-bg" alt="" aria-hidden="true">
      <div class="feed"></div>
      <header class="random-top">
        <button class="back-btn glass-pill" data-act="back">${icon('back', 22)}<span>${ownedOnly ? 'ホーム' : '戻る'}</span></button>
        <div class="nav-spacer">${ownedOnly ? `<span class="mode-pill">${icon('star', 14)}<span>当てた画像</span></span>` : ''}</div>
        <button class="chip-btn glass" data-act="tag"></button>
      </header>
      <div class="random-empty" hidden></div>
      ${ownedOnly ? tabBarHTML('gacha-feed') : ''}
    </div>`);
  root.appendChild(el);
  if (ownedOnly) bindTabBar(el);
  const feed = $('.feed', el);

  /** @type {{cid:string, img:string, el:HTMLElement}[]} */
  let slides = [];
  let current = 0;

  // ---------- 対象と抽選 ----------
  function pool() {
    return S.counters().filter((c) => S.matchTags(c, keep.tags, keep.tagMode) && imagesFor(c).length > 0);
  }
  function pickCounter(excludeCid) {
    const list = pool();
    if (!list.length) return null;
    const others = list.filter((c) => c.id !== excludeCid);
    const from = others.length ? others : list;
    return from[rand(from.length)];
  }
  function pickImage(c) {
    const imgs = imagesFor(c);
    return imgs[rand(imgs.length)];
  }
  const imgsOfId = (cid) => {
    const c = S.counter(cid);
    return c ? imagesFor(c) : [];
  };

  // ---------- スライド ----------
  function slideHTML(c) {
    const imgs = imagesFor(c);
    return `
      <section class="slide" data-cid="${esc(c.id)}">
        <div class="strip">
          ${imgs.map((id) => `<div class="frame" data-img="${esc(id)}"><img class="frame-bg" alt="" aria-hidden="true"><img class="frame-img" alt=""></div>`).join('')}
        </div>
        <div class="slide-shade"></div>
        <aside class="rail">
          <button class="rail-btn avatar" data-act="detail" aria-label="${esc(c.name)}の詳細"></button>
          <button class="rail-btn like" data-act="like" aria-label="カウント＋1">
            <span class="heart">${icon('heart', 36)}</span>
            <span class="rail-num total"></span>
          </button>
          <button class="rail-btn minus" data-act="dec" aria-label="カウント−1">
            <span class="minus-face">${icon('minus', 20)}</span>
          </button>
          <button class="rail-btn fit" data-act="fill" aria-label="画像の表示サイズを切り替え">
            <span class="minus-face fit-face"></span>
            <span class="rail-label"></span>
          </button>
        </aside>
        <div class="caption">
          <button class="cap-name" data-act="detail"></button>
          <div class="cap-sub"><span class="cap-today"></span><span class="cap-page"></span></div>
          ${imgs.length > 1 ? `<div class="dots">${imgs.map(() => '<i></i>').join('')}</div>` : ''}
        </div>
      </section>`;
  }

  function addSlide(c, imgId) {
    const node = h(slideHTML(c));
    feed.appendChild(node);
    const s = { cid: c.id, img: imgId || pickImage(c), el: node };
    slides.push(s);
    paintSlideInfo(s);
    paintFill();
    S.imageURL(c.iconImageId).then((u) => {
      $('.avatar', node).innerHTML = u ? `<img src="${u}" alt="">` : `<span class="ph" style="${placeholderStyle(c.name)}">${esc([...c.name][0] || '?')}</span>`;
    });
    // 最初に表示する画像の位置へ横スクロール
    const strip = $('.strip', node);
    const idx = Math.max(0, imagesFor(c).indexOf(s.img));
    s.ready = loadFrame(node, idx).then(() => {
      strip.scrollLeft = idx * strip.clientWidth;
      paintPage(s);
    });
    strip.addEventListener('scroll', debounce(() => onStripScroll(s), 60), { passive: true });
    return s;
  }

  /** 画像は近くのものから順に読み込む */
  async function loadFrame(node, i) {
    const f = $$('.frame', node)[i];
    if (!f || f.dataset.loaded) return;
    f.dataset.loaded = '1';
    const url = await S.imageURL(f.dataset.img);
    $('.frame-img', f).src = url || '';
    $('.frame-bg', f).src = url || '';
  }
  function loadAround(s) {
    const imgs = imgsOfId(s.cid);
    const i = imgs.indexOf(s.img);
    for (const j of [i, i + 1, i - 1]) if (j >= 0 && j < imgs.length) loadFrame(s.el, j);
  }

  function onStripScroll(s) {
    const strip = $('.strip', s.el);
    const imgs = imgsOfId(s.cid);
    const i = Math.round(strip.scrollLeft / Math.max(1, strip.clientWidth));
    if (imgs[i] && imgs[i] !== s.img) {
      s.img = imgs[i];
      haptic();
      if (slides[current] === s) keep.last = { cid: s.cid, img: s.img };
    }
    paintPage(s);
    loadAround(s);
  }

  /** 縦長枠の外側（横に広い画面のとき）に、今見ている画像をぼかして表示 */
  async function paintPageBg() {
    const s = slides[current];
    if (!s) return;
    const url = await S.imageURL(s.img);
    const bg = $('.page-bg', el);
    if (url && bg.getAttribute('src') !== url) bg.src = url;
  }

  function paintPage(s) {
    if (slides[current] === s) paintPageBg();
    if (ownedOnly) paintRarity(s);
    const imgs = imgsOfId(s.cid);
    const i = imgs.indexOf(s.img);
    $('.cap-page', s.el).textContent = imgs.length > 1 ? `画像 ${i + 1} / ${imgs.length}` : '';
    $$('.dots i', s.el).forEach((d, j) => d.classList.toggle('on', j === i));
  }

  /** ガチャモード：今の画像のレア度を名前の横に表示 */
  function paintRarity(s) {
    const c = S.counter(s.cid);
    let b = $('.cap-rarity', s.el);
    if (!b) {
      b = h('<span class="cap-rarity"></span>');
      $('.cap-name', s.el).before(b);
    }
    const t = S.rarityOf(c, s.img);
    b.innerHTML = t === 'off' ? '' : tierBadge(t);
  }

  function paintSlideInfo(s) {
    const c = S.counter(s.cid);
    if (!c) return;
    $('.cap-name', s.el).textContent = c.name;
    if (ownedOnly) paintRarity(s);
    $('.total', s.el).textContent = fmtCount(S.total(c.id));
    const sd = S.selectedDay();
    const n = S.countOn(c.id, sd);
    $('.cap-today', s.el).textContent = `累計 ${fmtCount(S.total(c.id))}回`;
    $('.like', s.el).classList.toggle('liked', n > 0);
    $('.minus', s.el).toggleAttribute('data-disabled', n === 0);
  }

  function fillAhead() {
    while (slides.length - current - 1 < AHEAD) {
      const prev = slides[slides.length - 1];
      const c = pickCounter(prev?.cid);
      if (!c) break;
      addSlide(c);
    }
    // 古いスライドを捨てる（見えている位置は保つ）
    if (slides.length > MAX_SLIDES && current > 10) {
      const n = slides.length - MAX_SLIDES;
      const hgt = feed.clientHeight;
      for (const s of slides.splice(0, n)) s.el.remove();
      current -= n;
      feed.scrollTop -= n * hgt;
    }
  }

  function onFeedScroll() {
    const i = Math.round(feed.scrollTop / Math.max(1, feed.clientHeight));
    if (i !== current && slides[i]) {
      current = i;
      haptic();
      const s = slides[i];
      keep.last = { cid: s.cid, img: s.img };
      paintPageBg();
      paintSlideInfo(s);
      loadAround(s);
      fillAhead();
    }
  }
  feed.addEventListener('scroll', debounce(onFeedScroll, 50), { passive: true });

  function build(first) {
    feed.innerHTML = '';
    slides = [];
    current = 0;
    if (!pool().length) return paintEmpty();
    $('.random-empty', el).hidden = true;
    el.classList.remove('is-empty');
    const fc = first && S.counter(first.cid);
    const c0 = fc && imagesFor(fc).length && S.matchTags(fc, keep.tags, keep.tagMode) ? fc : pickCounter(null);
    const s0 = addSlide(c0, first && imagesFor(c0).includes(first.img) ? first.img : null);
    keep.last = { cid: s0.cid, img: s0.img };
    paintPageBg();
    fillAhead();
    feed.scrollTop = 0;
    if (!hintSeen()) showHint();
  }

  function showHint() {
    const hint = h(`<div class="swipe-hint">
      <div class="hint-row">${icon('swipeUp', 28)}<span>上にスワイプで次へ</span></div>
      <div class="hint-row">${icon('swipeSide', 28)}<span>横にスワイプで別の画像</span></div>
      <div class="hint-row">${icon('heart', 28)}<span>ダブルタップでカウント</span></div>
      <button class="primary-btn">OK</button>
    </div>`);
    el.appendChild(hint);
    hint.addEventListener('click', () => {
      markHintSeen();
      hint.classList.add('hide');
      setTimeout(() => hint.remove(), 250);
    });
  }

  function paintTag() {
    const list = [...keep.tags];
    const label = !list.length ? 'すべて' : list.length === 1 ? list[0] : `${list[0]} ほか${list.length - 1}`;
    $('[data-act="tag"]', el).innerHTML = `${icon('tag', 16)}<span>${esc(label)}</span>${icon('chevD', 14)}`;
  }

  // 画像の表示サイズ：全体を表示（余白あり）⇔ 画面いっぱい
  function paintFill() {
    const fill = !!S.settings().randomFill;
    el.classList.toggle('fill', fill);
    for (const b of $$('[data-act="fill"]', el)) {
      $('.fit-face', b).innerHTML = icon(fill ? 'fitIn' : 'fitFill', 20);
      $('.rail-label', b).textContent = fill ? '全体' : '拡大';
    }
  }

  function paintEmpty() {
    el.classList.add('is-empty');
    const box = $('.random-empty', el);
    box.hidden = false;
    const anyCounter = S.counters().length > 0;
    box.innerHTML = `<div class="empty">
      <div class="empty-icon">${icon('shuffle', 40)}</div>
      <p class="empty-title">${
        ownedOnly
          ? keep.tags.size
            ? '選んだタグでは、まだ当てた画像がありません'
            : 'まだガチャで当てた画像がありません'
          : keep.tags.size
          ? '選んだタグには画像がありません'
          : '表示できる画像がありません'
      }</p>
      <p>${
        ownedOnly
          ? 'ガチャを引いて当てた画像だけが、ここに流れてきます。'
          : anyCounter
          ? 'カウンターの詳細画面の「ギャラリー」から<br>画像を追加すると、ここにランダムで出てきます。'
          : 'まずはホームの＋からカウンターを登録しましょう。'
      }</p>
      ${ownedOnly ? '<button class="primary-btn" data-act="to-gacha">ガチャを引きにいく</button>' : ''}
      ${keep.tags.size ? '<button class="primary-btn" data-act="all">すべてから選ぶ</button>' : ''}
    </div>`;
  }

  function openTagPicker() {
    const tags = S.allTags();
    const sel = new Set([...keep.tags].filter((t) => tags.includes(t)));
    let mode = keep.tagMode;
    const body = h('<div class="tag-picker"></div>');
    const paint = () => {
      body.innerHTML = `
        <p class="hint">複数選べます。何も選ばなければすべてが対象です。</p>
        <div class="tag-grid">
          ${tags.map((t) => `<button class="tag-chip big ${sel.has(t) ? 'on' : ''}" data-t="${esc(t)}">${sel.has(t) ? icon('check', 15) : ''}${esc(t)}</button>`).join('') || '<p class="muted">タグはまだありません</p>'}
        </div>
        ${
          sel.size >= 2
            ? `<div class="segmented small-seg"><button data-m="any" aria-selected="${mode === 'any'}">どれかを含む</button><button data-m="all" aria-selected="${mode === 'all'}">すべて含む</button></div>`
            : ''
        }
        ${sel.size ? '<button class="text-btn" data-clear>選択をクリア</button>' : ''}`;
    };
    paint();
    body.addEventListener('click', (e) => {
      const t = e.target.closest('[data-t]');
      if (t) sel.has(t.dataset.t) ? sel.delete(t.dataset.t) : sel.add(t.dataset.t);
      const m = e.target.closest('[data-m]');
      if (m) mode = m.dataset.m;
      if (e.target.closest('[data-clear]')) sel.clear();
      if (t || m || e.target.closest('[data-clear]')) {
        haptic();
        paint();
      }
    });
    openSheet({
      title: 'ランダムの対象',
      body,
      right: '完了',
      onRight: (sheet) => {
        keep.tags = sel;
        keep.tagMode = mode;
        sheet.close();
        paintTag();
        build(null);
      },
    });
  }

  // ---------- カウント ----------
  function like(s, x, y) {
    click('up');
    haptic();
    S.increment(s.cid).catch(() => toast('保存に失敗しました'));
    pressAnim($('.heart', s.el));
    if (S.settings().skin === 'night') inkBurst(s.el);
    else if (x !== undefined) burst(s.el, x, y);
  }

  /** ダブルタップした場所にハートを出す */
  function burst(slideEl, x, y) {
    const r = slideEl.getBoundingClientRect();
    const b = h(`<div class="heart-burst" style="left:${x - r.left}px;top:${y - r.top}px">${icon('heart', 100)}</div>`);
    b.style.setProperty('--rot', `${rand(30) - 15}deg`);
    slideEl.appendChild(b);
    setTimeout(() => b.remove(), 850);
  }

  // ---------- 操作 ----------
  const slideOf = (node) => slides.find((s) => s.el === node.closest('.slide'));

  el.addEventListener('click', (e) => {
    const b = e.target.closest('[data-act]');
    if (!b) return;
    const s = slideOf(b);
    switch (b.dataset.act) {
      case 'back':
        back();
        break;
      case 'tag':
        openTagPicker();
        break;
      case 'to-gacha':
        location.replace('#/gacha');
        break;
      case 'all':
        keep.tags = new Set();
        paintTag();
        build(null);
        break;
      case 'detail':
        if (s) nav(`#/detail/${encodeURIComponent(s.cid)}`);
        break;
      case 'like':
        if (s) like(s);
        break;
      case 'fill':
        haptic();
        S.setSetting('randomFill', !S.settings().randomFill);
        paintFill();
        break;
      case 'dec':
        if (!s || S.countOn(s.cid, S.selectedDay()) === 0) return;
        pressAnim($('.minus-face', b));
        click('down');
        haptic();
        S.decrement(s.cid);
        break;
    }
  });

  // ダブルタップ＝カウント、シングルタップ＝操作表示の切り替え
  let lastTap = null;
  let singleTimer = null;
  let downAt = null;
  feed.addEventListener('pointerdown', (e) => {
    downAt = { x: e.clientX, y: e.clientY, t: Date.now() };
  });
  feed.addEventListener('pointerup', (e) => {
    if (!downAt || e.target.closest('[data-act]')) return;
    const moved = Math.hypot(e.clientX - downAt.x, e.clientY - downAt.y);
    downAt = null;
    if (moved > 12) return; // スワイプは無視
    const now = Date.now();
    if (lastTap && now - lastTap.t < 320 && Math.hypot(e.clientX - lastTap.x, e.clientY - lastTap.y) < 40) {
      clearTimeout(singleTimer);
      lastTap = null;
      const s = slideOf(e.target);
      if (s) like(s, e.clientX, e.clientY);
      return;
    }
    lastTap = { t: now, x: e.clientX, y: e.clientY };
    clearTimeout(singleTimer);
    singleTimer = setTimeout(() => el.classList.toggle('ui-hidden'), 330);
  });
  feed.addEventListener('dblclick', (e) => e.preventDefault());

  // キーボード（iPad のキーボードなど）
  const onKey = (e) => {
    if (document.querySelector('.sheet-root')) return;
    const s = slides[current];
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      feed.scrollBy({ top: (e.key === 'ArrowDown' ? 1 : -1) * feed.clientHeight, behavior: 'smooth' });
    } else if ((e.key === 'ArrowRight' || e.key === 'ArrowLeft') && s) {
      const strip = $('.strip', s.el);
      strip.scrollBy({ left: (e.key === 'ArrowRight' ? 1 : -1) * strip.clientWidth, behavior: 'smooth' });
    } else if (e.key === ' ' && s) {
      e.preventDefault();
      like(s);
    }
  };
  document.addEventListener('keydown', onKey);

  // 画面の向きや大きさが変わったら位置を合わせ直す
  const onResize = debounce(() => {
    feed.scrollTop = current * feed.clientHeight;
    for (const s of slides) {
      const strip = $('.strip', s.el);
      strip.scrollLeft = Math.max(0, imgsOfId(s.cid).indexOf(s.img)) * strip.clientWidth;
    }
  }, 120);
  window.addEventListener('resize', onResize);

  const unsub = S.subscribe((ev) => {
    if (ev.type === 'count') {
      for (const s of slides) {
        if (s.cid !== ev.cid) continue;
        paintSlideInfo(s);
        popAnim($('.total', s.el));
      }
    } else if (ev.type === 'selectedDay') {
      slides.forEach(paintSlideInfo);
    } else if (
      ev.type === 'counters' ||
      (ownedOnly && (ev.type === 'gacha' || (ev.type === 'settings' && (ev.key === 'gachaOwned' || ev.key === 'gachaTiers'))))
    ) {
      // 画像の追加・削除（ガチャモードでは入手状況の変化）があったら、今見ているものから作り直す
      const cur = slides[current];
      const still = cur && imgsOfId(cur.cid).includes(cur.img);
      const changed = slides.some((s) => !S.counter(s.cid) || $$('.frame', s.el).length !== imgsOfId(s.cid).length);
      if (changed || !still) build(still ? { cid: cur.cid, img: cur.img } : null);
      else slides.forEach(paintSlideInfo);
    }
  });

  paintTag();
  const startC = startCid && S.counter(startCid);
  build(startC ? { cid: startC.id, img: null } : keep.last);

  return {
    destroy() {
      unsub();
      document.removeEventListener('keydown', onKey);
      window.removeEventListener('resize', onResize);
      clearTimeout(singleTimer);
    },
  };
}
