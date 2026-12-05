// ランダム画面：登録した画像からランダムに1枚表示し、その場でカウントもできる
import * as S from '../store.js';
import { h, esc, $, fmtCount, fmtYMD, parseDayKey, todayKey } from '../util.js';
import { icon } from '../icons.js';
import { openSheet, toast, pressAnim, popAnim, placeholderStyle } from '../ui.js';
import { click, haptic } from '../feedback.js';

// 画面を離れても保持する状態
const keep = {
  tag: null, // 対象タグ（null = すべて）
  history: [], // 表示した {cid, img} の履歴（「1つ前」用）
};
const HISTORY_MAX = 50;

const rand = (n) => Math.floor(Math.random() * n);

export function renderRandom(root, nav, startCid) {
  root.innerHTML = '';
  const el = h(`
    <div class="random-page">
      <div class="random-stage">
        <img class="random-bg" alt="" aria-hidden="true">
        <img class="random-img" alt="">
      </div>
      <header class="random-top">
        <button class="back-btn glass-pill" data-act="back">${icon('back', 22)}<span>戻る</span></button>
        <div class="nav-spacer"></div>
        <button class="chip-btn glass" data-act="tag"></button>
      </header>
      <div class="random-panel">
        <button class="random-who" data-act="detail">
          <span class="random-avatar"></span>
          <span class="random-text">
            <span class="random-name"></span>
            <span class="random-sub"></span>
          </span>
          ${icon('chevR', 18, 'chev')}
        </button>
        <div class="random-actions">
          <button class="r-btn" data-act="prev" aria-label="1つ前に戻る">${icon('undo', 22)}<span>1つ前</span></button>
          <button class="r-btn" data-act="other-image">${icon('image', 22)}<span>この中の別の画像</span></button>
          <button class="r-btn primary" data-act="shuffle">${icon('shuffle', 24)}<span>別のにする</span></button>
        </div>
        <div class="random-count">
          <span class="rc-label"></span>
          <div class="qc-ctrl">
            <button class="round-btn" data-act="dec" aria-label="1減らす">${icon('minus', 22)}</button>
            <span class="qc-num"></span>
            <button class="round-btn accent big" data-act="inc" aria-label="1増やす">${icon('plus', 26)}</button>
          </div>
        </div>
      </div>
      <div class="random-empty" hidden></div>
    </div>`);
  root.appendChild(el);

  let cur = null; // {cid, img}

  // 対象（タグで絞り込み、画像が1枚以上あるもの）
  function pool() {
    return S.counters().filter((c) => (!keep.tag || c.tags.includes(keep.tag)) && S.imagesOf(c).length > 0);
  }

  function pickCounter(excludeCid) {
    const list = pool();
    if (!list.length) return null;
    const others = list.filter((c) => c.id !== excludeCid);
    const from = others.length ? others : list;
    return from[rand(from.length)];
  }

  function pickImage(c, excludeImg) {
    const imgs = S.imagesOf(c);
    const others = imgs.filter((x) => x !== excludeImg);
    const from = others.length ? others : imgs;
    return from[rand(from.length)];
  }

  function show(next, { push = true, dir = 1 } = {}) {
    if (push && cur) {
      keep.history.push(cur);
      if (keep.history.length > HISTORY_MAX) keep.history.shift();
    }
    cur = next;
    paint(dir);
  }

  function shuffle() {
    const c = pickCounter(cur?.cid);
    if (!c) return paintEmpty();
    show({ cid: c.id, img: pickImage(c) });
  }

  async function paint(dir = 1) {
    const c = cur && S.counter(cur.cid);
    if (!c || !S.imagesOf(c).includes(cur.img)) {
      // 削除などで表示中のものが無くなった
      cur = null;
      return shuffle();
    }
    $('.random-empty', el).hidden = true;
    el.classList.remove('is-empty');
    const url = await S.imageURL(cur.img);
    const main = $('.random-img', el);
    const bg = $('.random-bg', el);
    main.src = url || '';
    bg.src = url || '';
    main.animate(
      [
        { opacity: 0, transform: `translateX(${dir * 40}px) scale(.98)` },
        { opacity: 1, transform: 'none' },
      ],
      { duration: 260, easing: 'cubic-bezier(.2,.8,.2,1)' }
    );
    const iconUrl = await S.imageURL(c.iconImageId);
    $('.random-avatar', el).innerHTML = iconUrl
      ? `<img src="${iconUrl}" alt="">`
      : `<span class="ph" style="${placeholderStyle(c.name)}">${esc([...c.name][0] || '?')}</span>`;
    $('.random-name', el).textContent = c.name;
    const imgs = S.imagesOf(c);
    $('.random-sub', el).textContent = `画像 ${imgs.indexOf(cur.img) + 1} / ${imgs.length} ・ 累計 ${fmtCount(S.total(c.id))}回`;
    $('[data-act="other-image"]', el).toggleAttribute('data-disabled', imgs.length < 2);
    $('[data-act="prev"]', el).toggleAttribute('data-disabled', !keep.history.length);
    paintCount();
  }

  function paintCount() {
    if (!cur) return;
    const sd = S.selectedDay();
    const n = S.countOn(cur.cid, sd);
    $('.rc-label', el).textContent = sd === todayKey() ? '今日の回数' : `${fmtYMD(parseDayKey(sd))} の回数`;
    $('.qc-num', el).textContent = String(n);
    $('[data-act="dec"]', el).toggleAttribute('data-disabled', n === 0);
  }

  function paintTag() {
    $('[data-act="tag"]', el).innerHTML = `${icon('tag', 16)}<span>${esc(keep.tag ?? 'すべて')}</span>${icon('chevD', 14)}`;
  }

  function paintEmpty() {
    cur = null;
    el.classList.add('is-empty');
    const box = $('.random-empty', el);
    box.hidden = false;
    const anyCounter = S.counters().length > 0;
    box.innerHTML = `<div class="empty">
      <div class="empty-icon">${icon('shuffle', 40)}</div>
      <p class="empty-title">${keep.tag ? 'このタグには画像がありません' : '表示できる画像がありません'}</p>
      <p>${anyCounter ? 'カウンターの詳細画面の「ギャラリー」から<br>画像を追加すると、ここにランダムで出てきます。' : 'まずはホームの＋からカウンターを登録しましょう。'}</p>
      ${keep.tag ? '<button class="primary-btn" data-act="all">すべてから選ぶ</button>' : ''}
    </div>`;
  }

  function openTagPicker() {
    const tags = S.allTags();
    const body = h(`<div class="option-list">
      ${[null, ...tags]
        .map(
          (t) => `<button class="option ${keep.tag === t ? 'selected' : ''}" data-tag="${t === null ? '' : esc(t)}" data-all="${t === null ? 1 : 0}">
            <span>${t === null ? 'すべて' : `${icon('tag', 16)} ${esc(t)}`}</span>${keep.tag === t ? icon('check', 18) : ''}
          </button>`
        )
        .join('')}
    </div>`);
    const sheet = openSheet({ title: 'ランダムの対象', body });
    body.addEventListener('click', (e) => {
      const b = e.target.closest('[data-tag]');
      if (!b) return;
      keep.tag = b.dataset.all === '1' ? null : b.dataset.tag;
      keep.history = [];
      sheet.close();
      paintTag();
      cur = null;
      shuffle();
    });
  }

  el.addEventListener('click', (e) => {
    const b = e.target.closest('[data-act]');
    if (!b) {
      // 画像をタップすると操作パネルの表示／非表示
      // （スワイプ直後のクリックは無視）
      if (e.target.closest('.random-stage') && cur && Date.now() - swipedAt > 400) el.classList.toggle('ui-hidden');
      return;
    }
    switch (b.dataset.act) {
      case 'back':
        history.back();
        break;
      case 'tag':
        openTagPicker();
        break;
      case 'all':
        keep.tag = null;
        paintTag();
        shuffle();
        break;
      case 'shuffle':
        pressAnim(b);
        haptic();
        click('tap');
        shuffle();
        break;
      case 'other-image': {
        if (!cur) return;
        const c = S.counter(cur.cid);
        if (S.imagesOf(c).length < 2) {
          toast('このカウンターの画像は1枚だけです');
          return;
        }
        pressAnim(b);
        haptic();
        show({ cid: c.id, img: pickImage(c, cur.img) });
        break;
      }
      case 'prev': {
        const prev = keep.history.pop();
        if (!prev) return;
        pressAnim(b);
        show(prev, { push: false, dir: -1 });
        break;
      }
      case 'detail':
        if (cur) nav(`#/detail/${encodeURIComponent(cur.cid)}`);
        break;
      case 'inc':
        if (!cur) return;
        pressAnim(b);
        click('up');
        haptic();
        S.increment(cur.cid).catch(() => toast('保存に失敗しました'));
        break;
      case 'dec':
        if (!cur || S.countOn(cur.cid, S.selectedDay()) === 0) return;
        pressAnim(b);
        click('down');
        haptic();
        S.decrement(cur.cid);
        break;
    }
  });

  // スワイプ：左へ＝別のにする、右へ＝1つ前
  let sx = null;
  let sy = null;
  let swipedAt = 0;
  const stage = $('.random-stage', el);
  stage.addEventListener('pointerdown', (e) => {
    sx = e.clientX;
    sy = e.clientY;
  });
  stage.addEventListener('pointerup', (e) => {
    if (sx === null) return;
    const dx = e.clientX - sx;
    const dy = e.clientY - sy;
    sx = sy = null;
    if (Math.abs(dx) < 60 || Math.abs(dx) < Math.abs(dy)) return;
    swipedAt = Date.now();
    haptic();
    if (dx < 0) shuffle();
    else {
      const prev = keep.history.pop();
      if (prev) show(prev, { push: false, dir: -1 });
    }
  });

  const unsub = S.subscribe((ev) => {
    if (ev.type === 'count' && cur && ev.cid === cur.cid) {
      paintCount();
      popAnim($('.qc-num', el));
      const c = S.counter(cur.cid);
      const imgs = S.imagesOf(c);
      $('.random-sub', el).textContent = `画像 ${imgs.indexOf(cur.img) + 1} / ${imgs.length} ・ 累計 ${fmtCount(S.total(c.id))}回`;
    } else if (ev.type === 'counters') {
      if (cur) paint(0);
      else if (pool().length) shuffle();
    } else if (ev.type === 'selectedDay') {
      paintCount();
    }
  });

  paintTag();
  // 詳細画面から来たときはそのカウンターから、ホームから戻ってきたときは前回の最後の1枚から
  const startC = startCid && S.counter(startCid);
  const last = startC ? null : keep.history.pop();
  if (startC && S.imagesOf(startC).length) {
    if (keep.history.length) keep.history = [];
    cur = { cid: startC.id, img: pickImage(startC) };
    paint(0);
  } else if (last && S.counter(last.cid)) {
    cur = last;
    paint(0);
  } else shuffle();

  return {
    destroy() {
      unsub();
      // 次に開いたとき、最後に見ていた1枚から始められるようにする
      if (cur) keep.history.push(cur);
    },
  };
}
