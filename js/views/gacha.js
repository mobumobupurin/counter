// ガチャ画面：登録した画像をレア度つきで引く。当たったものからそのままカウントできる
import * as S from '../store.js';
import { h, esc, $, $$, fmtCount } from '../util.js';
import { icon } from '../icons.js';
import { openSheet, toast, pressAnim, popAnim } from '../ui.js';
import { click, haptic, fanfare } from '../feedback.js';
import { tierBadge } from './gachaSetup.js';
import { tabBarHTML, bindTabBar } from './tabs.js';

// 画面を離れても保持
const keep = { tags: new Set(), tagMode: 'any' };

const rand = (n) => Math.floor(Math.random() * n);
/** レア度の高さ（0 = 一番下） */
const levelOf = (tierId) => {
  const ids = S.tiers().map((t) => t.id);
  return ids.length - 1 - ids.indexOf(tierId);
};

/** カード（裏と表）。r = {c, img, tier, isNew?} */
export function cardHTML(r, extra = '') {
  return `<div class="g-card t-${esc(r.tier)} ${extra}">
    <div class="g-card-inner">
      <div class="g-face g-back"><span>${icon('star', 34)}</span></div>
      <div class="g-face g-front">
        <img class="g-bg" alt="" aria-hidden="true"><img class="g-img" alt="">
        <div class="g-shine"></div>
        <div class="g-badge">${tierBadge(r.tier)}</div>
        ${r.isNew ? '<div class="g-new">NEW!</div>' : ''}
        <div class="g-name">${esc(r.c.name)}</div>
      </div>
    </div>
  </div>`;
}
export async function fillCard(node, r) {
  const url = await S.imageURL(r.img);
  for (const im of $$('.g-bg, .g-img', node)) im.src = url || '';
}

/** コンプした瞬間の演出 */
export function completeBanner(container, completed, allComplete) {
  if (!completed.length && !allComplete) return;
  const names = completed.map((c) => `<li>${esc(c.name)}</li>`).join('');
  const b = h(`<div class="complete-banner">
    <div class="cb-inner">
      <p class="cb-title">${allComplete ? 'ALL COMPLETE!' : 'COMPLETE!'}</p>
      ${allComplete ? '<p class="cb-sub">すべてのカードを集めました！</p>' : ''}
      ${names ? `<ul class="cb-list">${names}</ul>` : ''}
      <p class="cb-sub small">タップで閉じる</p>
    </div>
  </div>`);
  container.appendChild(b);
  fanfare(4);
  haptic('strong');
  b.addEventListener('click', (e) => {
    e.stopPropagation();
    b.classList.add('hide');
    setTimeout(() => b.remove(), 250);
  });
}

export function renderGacha(root, nav) {
  root.innerHTML = '';
  const el = h(`
    <div class="gacha-page">
      <div class="gacha-rays" aria-hidden="true"></div>
      <header class="random-top gacha-top">
        <button class="back-btn glass-pill" data-act="back">${icon('back', 22)}<span>戻る</span></button>
        <div class="nav-spacer"></div>
        <button class="chip-btn glass" data-act="tag"></button>
        <button class="icon-btn glass" data-act="setup" aria-label="ガチャ設定">${icon('gear', 20)}</button>
      </header>
      <main class="gacha-main">
        <h1 class="gacha-title">GACHA</h1>
        <div class="gacha-orb" aria-hidden="true"><span></span></div>
        <p class="gacha-pool"></p>
        <div class="gacha-links">
          <button class="book-entry" data-act="book">
            <span class="be-label">${icon('grid', 18)}図鑑</span>
            <span class="be-bar"><i></i></span>
            <span class="be-num"></span>
          </button>
        </div>
        <button class="gacha-rates" data-act="rates"></button>
        <div class="gacha-buttons">
          <button class="gacha-btn" data-act="pull1"><b>1回</b><span>引く</span></button>
          <button class="gacha-btn ten" data-act="pull10"><b>10連</b><span>ガチャ</span></button>
        </div>
      </main>
      <div class="random-empty" hidden></div>
      ${tabBarHTML('gacha')}
    </div>`);
  root.appendChild(el);
  bindTabBar(el);

  const pool = () => S.gachaPool(keep.tags, keep.tagMode);

  function paint() {
    const list = [...keep.tags];
    const label = !list.length ? 'すべて' : list.length === 1 ? list[0] : `${list[0]} ほか${list.length - 1}`;
    $('[data-act="tag"]', el).innerHTML = `${icon('tag', 16)}<span>${esc(label)}</span>${icon('chevD', 14)}`;
    const p = pool();
    const empty = $('.random-empty', el);
    el.classList.toggle('is-empty', !p.length);
    empty.hidden = !!p.length;
    if (!p.length) {
      empty.innerHTML = `<div class="empty">
        <div class="empty-icon">${icon('star', 40)}</div>
        <p class="empty-title">${keep.tags.size ? '選んだタグには引ける画像がありません' : 'ガチャに出る画像がありません'}</p>
        <p>カウンターに画像を登録すると、ガチャで引けるようになります。<br>右上の⚙からレア度を決められます。</p>
        ${keep.tags.size ? '<button class="primary-btn" data-act="all">すべてから引く</button>' : ''}
      </div>`;
      return;
    }
    const eff = S.effectiveRates(p);
    $('.gacha-pool', el).textContent = `対象 ${p.length}枚`;
    const comp = S.completionAll(keep.tags, keep.tagMode);
    const pct = comp.total ? Math.floor((comp.owned / comp.total) * 100) : 0;
    $('.be-num', el).textContent = `${comp.owned} / ${comp.total}（${pct}%）`;
    $('.be-bar i', el).style.width = pct + '%';
    $('.book-entry', el).classList.toggle('complete', comp.complete);
    $('.gacha-rates', el).innerHTML = S.tiers()
      .filter((t) => eff[t.id] > 0)
      .map((t) => `<span>${tierBadge(t.id, t.name, 'mini')}<em>${eff[t.id] < 10 ? eff[t.id].toFixed(1) : Math.round(eff[t.id])}%</em></span>`)
      .join('');
  }

  // ---------- 引く ----------
  async function doPull(n) {
    const p = pool();
    if (!p.length) return;
    // 同じカードが複数回出ても別々に扱えるよう、1枚ずつコピーする
    const res = S.pull(n, p).map((r) => ({ ...r }));
    haptic();
    click('tap');
    // 入手済みにして、NEW とコンプを判定
    const { isNew, completed, allComplete } = await S.markOwned(res);
    res.forEach((r, i) => (r.isNew = isNew[i]));
    const done = { completed, allComplete };
    if (n === 1) showSingle(res[0], { animate: true, done });
    else showTen(res, done);
  }

  // ---------- 1回：演出 → 結果 ----------
  function particles(n, cls = '') {
    let s = '';
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2;
      const d = 120 + Math.random() * 260;
      s += `<i class="pt ${cls}" style="--dx:${Math.cos(a) * d}px;--dy:${Math.sin(a) * d}px;--d:${0.5 + Math.random() * 0.7}s;--s:${0.5 + Math.random()}"></i>`;
    }
    return `<div class="particles">${s}</div>`;
  }

  /** カードパック（n枚入り） */
  function packHTML(n) {
    const name = esc(S.settings().appName || 'カウンター');
    return `<div class="pack-wrap">
      <div class="pack">
        <div class="pack-top"><span class="pack-cut"></span></div>
        <div class="pack-body">
          <div class="pack-sheen"></div>
          <div class="pack-emblem">${icon('star', 46)}</div>
          <div class="pack-name">${name}</div>
          <div class="pack-sub">CARD PACK</div>
          ${n > 1 ? `<div class="pack-count">×${n}</div>` : ''}
        </div>
        <div class="pack-light"></div>
      </div>
      <p class="pack-hint">タップしてパックを開ける</p>
    </div>`;
  }

  /** パックを破る（レアほど震えて、漏れる光が派手になる）→ 終わったら then() */
  function tearPack(ov, lv, then) {
    if (ov.dataset.torn) return;
    ov.dataset.torn = '1';
    const go = () => {
      ov.classList.add('torn');
      click('tap');
      haptic(lv >= 2 ? 'strong' : 'light');
      setTimeout(then, 520 + lv * 60);
    };
    if (lv >= 3) {
      // 激アツ：パックが震えて光る
      ov.classList.add('pack-shake');
      haptic('strong');
      setTimeout(go, 650);
    } else go();
  }

  // ---------- 1回：パックを開ける → カードが出てくる → 表になる ----------
  function showSingle(r, { animate = false, onTop = false, done = null } = {}) {
    const lv = levelOf(r.tier);
    const ov = h(`
      <div class="gacha-reveal single t-${esc(r.tier)} lv-${lv} ${animate ? 'phase-pack' : 'revealed'} ${onTop ? 'on-top' : ''}">
        <div class="rv-bg"></div>
        <div class="rv-rays"></div>
        <div class="rv-flash"></div>
        ${particles(lv >= 2 ? 40 : 18)}
        ${animate ? packHTML(1) : ''}
        <div class="rv-stage">${cardHTML(r, animate ? 'face-down' : '')}</div>
        <div class="rv-info">
          <div class="rv-actions">
            <button class="rv-btn like" data-r="like"><span class="heart">${icon('heart', 26)}</span><span>カウント</span><b class="rv-total"></b></button>
            <button class="rv-btn" data-r="again">${icon('shuffle', 22)}<span>${onTop ? '閉じる' : 'もう1回'}</span></button>
            <button class="rv-btn" data-r="detail">${icon('chevR', 22)}<span>詳細へ</span></button>
          </div>
        </div>
        <button class="rv-close icon-btn glass" data-r="close" aria-label="閉じる">${icon('x', 20)}</button>
      </div>`);
    el.appendChild(ov);
    fillCard(ov, r);
    const paintTotal = () => {
      $('.rv-total', ov).textContent = `累計 ${fmtCount(S.total(r.c.id))}`;
    };
    paintTotal();

    const timers = [];
    const reveal = () => {
      if (ov.classList.contains('revealed')) return;
      timers.forEach(clearTimeout);
      ov.classList.remove('phase-pack', 'rising');
      ov.classList.add('revealed');
      $('.g-card', ov).classList.remove('face-down');
      fanfare(lv);
      haptic('strong');
      if (done) setTimeout(() => completeBanner(ov, done.completed, done.allComplete), 900);
    };
    const open = () =>
      tearPack(ov, lv, () => {
        // カードがパックから出てくる（裏向き）→ 少しして表に
        ov.classList.add('rising');
        timers.push(setTimeout(reveal, 750 + lv * 120));
      });

    ov.addEventListener('click', async (e) => {
      const b = e.target.closest('[data-r]');
      if (!ov.classList.contains('revealed')) {
        if (!ov.dataset.torn) open();
        else if (ov.classList.contains('rising')) reveal();
        return;
      }
      if (!b) return;
      switch (b.dataset.r) {
        case 'like':
          click('up');
          haptic();
          pressAnim($('.heart', b));
          S.increment(r.c.id).catch(() => toast('保存に失敗しました'));
          paintTotal();
          popAnim($('.rv-total', ov));
          b.classList.add('liked');
          break;
        case 'again':
          close();
          if (!onTop) setTimeout(() => doPull(1), 120);
          break;
        case 'detail':
          close();
          closeAll();
          nav(`#/detail/${encodeURIComponent(r.c.id)}`);
          break;
        case 'close':
          close();
          break;
      }
    });
    function close() {
      timers.forEach(clearTimeout);
      ov.classList.add('closing');
      setTimeout(() => ov.remove(), 220);
    }
  }

  // ---------- 10連：パックを開ける → 束を1枚ずつめくる → 一覧 ----------
  function showTen(res, done = null) {
    const best = Math.max(...res.map((r) => levelOf(r.tier)));
    const ov = h(`
      <div class="gacha-reveal ten lv-${best} phase-pack t-${esc(res.find((r) => levelOf(r.tier) === best).tier)}">
        <div class="rv-bg"></div>
        <div class="rv-rays"></div>
        ${packHTML(res.length)}
        <div class="ten-stack">
          ${res
            .map((r, i) => `<div class="stack-card t-${esc(r.tier)}" data-i="${i}" style="--i:${i}">${cardHTML(r, 'face-down')}</div>`)
            .slice()
            .reverse()
            .join('')}
        </div>
        <div class="stack-ui">
          <span class="stack-count"></span>
          <p class="stack-hint">タップでめくる</p>
        </div>
        <button class="stack-skip chip-btn glass" data-r="skip">スキップ ${icon('chevR', 14)}</button>
        <div class="ten-grid">
          ${res.map((r, i) => `<button class="ten-slot" data-i="${i}">${cardHTML(r, 'small')}</button>`).join('')}
        </div>
        <div class="rv-info">
          <div class="rv-actions">
            <button class="rv-btn" data-r="again">${icon('shuffle', 22)}<span>もう10連</span></button>
            <button class="rv-btn" data-r="close">${icon('x', 22)}<span>閉じる</span></button>
          </div>
          <p class="rv-skip">カードを押すと大きく表示</p>
        </div>
      </div>`);
    el.appendChild(ov);
    $$('.stack-card', ov).forEach((s) => fillCard(s, res[Number(s.dataset.i)]));
    $$('.ten-slot', ov).forEach((s, i) => fillCard(s, res[i]));

    let cur = 0; // 今いちばん上のカード
    let faceUp = false;
    const cardEl = (i) => $(`.stack-card[data-i="${i}"]`, ov);
    const paintCount = () => ($('.stack-count', ov).textContent = `${Math.min(cur + 1, res.length)} / ${res.length}`);

    const finish = () => {
      if (ov.classList.contains('done')) return;
      ov.classList.remove('phase-pack', 'phase-stack');
      ov.classList.add('done');
      fanfare(best);
      if (done) setTimeout(() => completeBanner(ov, done.completed, done.allComplete), 700);
    };
    const flipTop = () => {
      const c = cardEl(cur);
      if (!c) return;
      $('.g-card', c).classList.remove('face-down');
      c.classList.add('up');
      faceUp = true;
      const lv = levelOf(res[cur].tier);
      if (lv >= 2) {
        c.insertAdjacentHTML('beforeend', particles(lv >= 3 ? 30 : 16, 'small'));
        ov.classList.remove('flash-hit');
        void ov.offsetWidth;
        ov.classList.add('flash-hit');
        haptic('strong');
        fanfare(Math.min(lv, 3));
      } else click('tap');
    };
    const sendAway = () => {
      const c = cardEl(cur);
      if (c) c.classList.add('gone');
      faceUp = false;
      cur++;
      if (cur >= res.length) setTimeout(finish, 250);
      else paintCount();
    };
    const open = () =>
      tearPack(ov, best, () => {
        ov.classList.remove('phase-pack');
        ov.classList.add('phase-stack');
        paintCount();
      });

    ov.addEventListener('click', (e) => {
      const b = e.target.closest('[data-r]');
      if (b?.dataset.r === 'skip') return finish();
      if (ov.classList.contains('phase-pack')) {
        if (!ov.dataset.torn) open();
        return;
      }
      if (ov.classList.contains('phase-stack')) {
        if (faceUp) sendAway();
        else flipTop();
        return;
      }
      if (b) {
        if (b.dataset.r === 'again') {
          close();
          setTimeout(() => doPull(10), 120);
        } else close();
        return;
      }
      const slot = e.target.closest('.ten-slot');
      if (slot) showSingle(res[Number(slot.dataset.i)], { onTop: true });
    });
    function close() {
      ov.classList.add('closing');
      setTimeout(() => ov.remove(), 220);
    }
  }

  function closeAll() {
    for (const o of $$('.gacha-reveal', el)) o.remove();
  }

  // ---------- タグ ----------
  function openTagPicker() {
    const tags = S.allTags();
    const sel = new Set([...keep.tags].filter((t) => tags.includes(t)));
    let mode = keep.tagMode;
    const body = h('<div class="tag-picker"></div>');
    const draw = () => {
      body.innerHTML = `
        <p class="hint">複数選べます。何も選ばなければすべてが対象です。</p>
        <div class="tag-grid">
          ${tags.map((t) => `<button class="tag-chip big ${sel.has(t) ? 'on' : ''}" data-t="${esc(t)}">${sel.has(t) ? icon('check', 15) : ''}${esc(t)}</button>`).join('') || '<p class="muted">タグはまだありません</p>'}
        </div>
        ${sel.size >= 2 ? `<div class="segmented small-seg"><button data-m="any" aria-selected="${mode === 'any'}">どれかを含む</button><button data-m="all" aria-selected="${mode === 'all'}">すべて含む</button></div>` : ''}
        ${sel.size ? '<button class="text-btn" data-clear>選択をクリア</button>' : ''}`;
    };
    draw();
    body.addEventListener('click', (e) => {
      const t = e.target.closest('[data-t]');
      if (t) sel.has(t.dataset.t) ? sel.delete(t.dataset.t) : sel.add(t.dataset.t);
      const m = e.target.closest('[data-m]');
      if (m) mode = m.dataset.m;
      if (e.target.closest('[data-clear]')) sel.clear();
      if (t || m || e.target.closest('[data-clear]')) draw();
    });
    openSheet({
      title: 'ガチャの対象',
      body,
      right: '完了',
      onRight: (sheet) => {
        keep.tags = sel;
        keep.tagMode = mode;
        sheet.close();
        paint();
      },
    });
  }

  el.addEventListener('click', (e) => {
    if (e.target.closest('.gacha-reveal')) return;
    const b = e.target.closest('[data-act]');
    if (!b) return;
    switch (b.dataset.act) {
      case 'back':
        history.back();
        break;
      case 'setup':
        nav('#/gacha-setup');
        break;
      case 'book':
        location.replace('#/gacha-book');
        break;
      case 'tag':
        openTagPicker();
        break;
      case 'all':
        keep.tags = new Set();
        paint();
        break;
      case 'rates':
      case 'setup2':
        nav('#/gacha-setup');
        break;
      case 'pull1':
        pressAnim(b);
        doPull(1);
        break;
      case 'pull10':
        pressAnim(b);
        doPull(10);
        break;
    }
  });

  const unsub = S.subscribe((ev) => {
    if (ev.type === 'counters' || ev.type === 'gacha' || (ev.type === 'settings' && (ev.key === 'gachaTiers' || ev.key === 'gachaOwned'))) paint();
  });
  paint();
  return {
    onShow: paint,
    destroy() {
      unsub();
      closeAll();
    },
  };
}
