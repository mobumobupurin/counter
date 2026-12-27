// コレクション：ガチャで集めたカードだけ見られる。未入手は「？」で隠す
import { back } from '../nav.js';
import * as S from '../store.js';
import { h, esc, $, $$, fmtCount } from '../util.js';
import { icon } from '../icons.js';
import { toast, pressAnim, popAnim, confirmDialog, placeholderStyle, openSheet } from '../ui.js';
import { click, haptic } from '../feedback.js';
import { tierBadge } from './gachaSetup.js';
import { cardHTML, fillCard } from './gacha.js';
import { tabBarHTML, bindTabBar } from './tabs.js';

// 画面を離れても保持する表示状態
const keep = {
  view: 'group', // group = カウンター別 / all = 全カード（レア度順）
  filter: 'all', // all / owned / locked
  sort: 'order', // order = 並び順 / comp = コンプ率 / name = 名前
  query: '',
  collapsed: new Set(), // 折りたたんだカウンター
};

/**
 * 入手済みカードを大きく表示（ここからカウントもできる）
 * list を渡すと、左右スワイプ・矢印でその中の入手済みカードを順に見られる
 */
export function openCardView(c, img, nav, list = null) {
  const items = (list || [{ cid: c.id, img }]).filter((x) => S.counter(x.cid) && S.isOwned(x.img));
  let idx = Math.max(0, items.findIndex((x) => x.img === img));
  const ov = h(`
    <div class="gacha-reveal single revealed on-top book-view">
      <div class="rv-bg"></div>
      <div class="rv-stage"></div>
      ${items.length > 1 ? `<button class="bv-nav prev" data-r="prev" aria-label="前のカード">${icon('chevL', 26)}</button><button class="bv-nav next" data-r="next" aria-label="次のカード">${icon('chevR', 26)}</button>` : ''}
      <div class="rv-info">
        <p class="bv-count"></p>
        <div class="rv-actions">
          <button class="rv-btn like" data-r="like"><span class="heart">${icon('heart', 26)}</span><span>カウント</span><b class="rv-total"></b></button>
          <button class="rv-btn" data-r="close">${icon('x', 22)}<span>閉じる</span></button>
          <button class="rv-btn" data-r="detail">${icon('chevR', 22)}<span>詳細へ</span></button>
        </div>
      </div>
    </div>`);
  document.body.appendChild(ov);
  const cur = () => {
    const x = items[idx];
    const cc = S.counter(x.cid);
    return { c: cc, img: x.img, tier: S.rarityOf(cc, x.img) };
  };
  const paintTotal = () => ($('.rv-total', ov).textContent = `累計 ${fmtCount(S.total(cur().c.id))}`);
  function paint(dir = 0) {
    const r = cur();
    ov.className = ov.className.replace(/\bt-\S+/g, '').trim() + ` t-${r.tier}`;
    $('.rv-stage', ov).innerHTML = cardHTML(r);
    fillCard(ov, r);
    $('.bv-count', ov).textContent = `入手 ${S.ownedCount(r.img)}回${items.length > 1 ? `　${idx + 1} / ${items.length}` : ''}`;
    paintTotal();
    if (dir) $('.g-card', ov).animate([{ opacity: 0, transform: `translateX(${dir * 40}px)` }, { opacity: 1, transform: 'none' }], { duration: 220, easing: 'ease-out' });
  }
  const move = (d) => {
    if (items.length < 2) return;
    idx = (idx + d + items.length) % items.length;
    haptic();
    paint(d);
  };
  const close = () => {
    document.removeEventListener('keydown', onKey);
    ov.classList.add('closing');
    setTimeout(() => ov.remove(), 200);
  };
  const onKey = (e) => {
    if (e.key === 'ArrowLeft') move(-1);
    if (e.key === 'ArrowRight') move(1);
    if (e.key === 'Escape') close();
  };
  document.addEventListener('keydown', onKey);
  // 左右スワイプ
  let sx = null;
  let sy = null;
  ov.addEventListener('pointerdown', (e) => ((sx = e.clientX), (sy = e.clientY)));
  ov.addEventListener('pointerup', (e) => {
    if (sx === null) return;
    const dx = e.clientX - sx;
    const dy = e.clientY - sy;
    sx = sy = null;
    if (e.target.closest('[data-r]')) return;
    if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy)) {
      swiped = Date.now();
      move(dx < 0 ? 1 : -1);
    } else if (dy > 90) {
      swiped = Date.now();
      close(); // 下へスワイプで閉じる
    }
  });
  let swiped = 0;
  ov.addEventListener('click', (e) => {
    const b = e.target.closest('[data-r]');
    if (!b) {
      if (e.target.classList.contains('rv-bg') && Date.now() - swiped > 300) close();
      return;
    }
    const r = cur();
    if (b.dataset.r === 'prev') move(-1);
    else if (b.dataset.r === 'next') move(1);
    else if (b.dataset.r === 'like') {
      click('up');
      haptic();
      pressAnim($('.heart', b));
      S.increment(r.c.id).catch(() => toast('保存に失敗しました'));
      paintTotal();
      popAnim($('.rv-total', ov));
    } else if (b.dataset.r === 'detail') {
      close();
      nav(`#/detail/${encodeURIComponent(r.c.id)}`);
    } else close();
  });
  paint();
}

export function renderGachaBook(root, nav) {
  root.innerHTML = '';
  const el = h(`
    <div class="gacha-book">
      <header class="nav-bar book-nav">
        <button class="back-btn" data-act="back">${icon('back', 22)}<span>ホーム</span></button>
        <h1 class="nav-title">図鑑</h1>
        <div class="nav-spacer"></div>
      </header>
      <section class="book-summary"></section>
      <div class="book-tools">
        <div class="segmented book-seg">
          <button data-view="group">カウンター別</button>
          <button data-view="all">全カード</button>
        </div>
        <div class="book-filters">
          <div class="book-chips"></div>
        </div>
        <div class="book-row2">
          <label class="search small book-search">${icon('search', 16)}<input type="search" placeholder="名前で探す" autocomplete="off"><button class="search-clear" data-act="clear" hidden aria-label="消す">${icon('xCircle', 16)}</button></label>
          <label class="book-sort">${icon('chevD', 14)}<select aria-label="並び替え">
            <option value="order">並び順</option><option value="comp">コンプ率順</option><option value="name">名前順</option>
          </select></label>
        </div>
      </div>
      <div class="book-list"></div>
      <div class="book-foot"><button class="text-btn danger-text" data-act="reset">図鑑をリセット</button></div>
      ${tabBarHTML('gacha-book')}
    </div>`);
  root.appendChild(el);
  bindTabBar(el);
  const search = $('.book-search input', el);
  search.value = keep.query;
  $('.book-sort select', el).value = keep.sort;

  const pct = (o, t) => (t ? Math.floor((o / t) * 100) : 0);

  // ---------- 集計（1行にまとめる） ----------
  function paintSummary() {
    const all = S.completionAll();
    const per = Object.fromEntries(S.tiers().map((t) => [t.id, { owned: 0, total: 0 }]));
    for (const c of S.counters()) {
      for (const img of S.cardsOf(c)) {
        const t = S.rarityOf(c, img);
        per[t].total++;
        if (S.isOwned(img)) per[t].owned++;
      }
    }
    const p = pct(all.owned, all.total);
    $('.book-summary', el).innerHTML = `
      <div class="bs-row ${all.complete ? 'complete' : ''}">
        <div class="bs-ring" style="--p:${p}"><span>${p}<small>%</small></span></div>
        <div class="bs-info">
          <div class="bs-line"><b>${all.owned}</b> / ${all.total} 枚${all.complete ? '<span class="comp-tag">ALL COMPLETE</span>' : ''}</div>
          <div class="bs-line sub">コンプしたカウンター ${all.completeCounters} / ${all.counters}</div>
          <div class="bs-tiers">${S.tiers()
            .filter((t) => per[t.id].total)
            .map((t) => `<span class="${per[t.id].owned === per[t.id].total ? 'done' : ''}">${tierBadge(t.id, t.name, 'mini')}<em>${per[t.id].owned}/${per[t.id].total}</em></span>`)
            .join('')}</div>
        </div>
      </div>`;
  }

  function paintTools() {
    $$('[data-view]', el).forEach((b) => b.setAttribute('aria-selected', String(b.dataset.view === keep.view)));
    const all = S.completionAll();
    const chips = [
      ['all', 'すべて', all.total],
      ['owned', '入手済み', all.owned],
      ['locked', '未入手', all.total - all.owned],
    ];
    $('.book-chips', el).innerHTML = chips
      .map(([k, l, n]) => `<button class="tag-chip ${keep.filter === k ? 'on' : ''}" data-filter="${k}">${l}<em>${n}</em></button>`)
      .join('');
    $('.book-sort', el).hidden = keep.view === 'all';
    $('[data-act="clear"]', el).hidden = !keep.query;
  }

  // ---------- 一覧 ----------
  const passFilter = (img) => (keep.filter === 'owned' ? S.isOwned(img) : keep.filter === 'locked' ? !S.isOwned(img) : true);
  const matchQuery = (c) => !keep.query.trim() || c.name.toLowerCase().includes(keep.query.trim().toLowerCase());

  function cardTile(c, img, url) {
    const tier = S.rarityOf(c, img);
    const n = S.ownedCount(img);
    return n
      ? `<button class="book-card t-${esc(tier)}" data-cid="${esc(c.id)}" data-img="${esc(img)}" aria-label="${esc(c.name)} ${esc(S.tierName(tier))}">
           <img src="${url || ''}" alt="" loading="lazy" decoding="async">${tierBadge(tier, undefined, 'mini')}${n > 1 ? `<span class="dup">×${n}</span>` : ''}
         </button>`
      : `<div class="book-card locked t-${esc(tier)}" aria-label="未入手 ${esc(S.tierName(tier))}">${tierBadge(tier, undefined, 'mini')}<span class="q">?</span></div>`;
  }

  /** 表示中の入手済みカード（大きく表示したときに左右で順に見るため） */
  let shown = [];

  async function paintList() {
    const box = $('.book-list', el);
    shown = [];
    let counters = [...S.counters()].filter((c) => S.cardsOf(c).length && matchQuery(c));
    if (!S.counters().some((c) => S.cardsOf(c).length)) {
      box.innerHTML = '<div class="empty"><p class="empty-title">カードがありません</p><p>カウンターに画像を登録すると、ガチャのカードになります。</p></div>';
      return;
    }
    const tierIdx = Object.fromEntries(S.tiers().map((t, i) => [t.id, i]));
    let html = '';
    if (keep.view === 'all') {
      // 全カードをレア度ごとに
      counters.sort(S.byOrder);
      const groups = S.tiers().map((t) => ({ t, items: [] }));
      for (const c of counters) for (const img of S.cardsOf(c)) if (passFilter(img)) groups[tierIdx[S.rarityOf(c, img)]].items.push({ c, img });
      for (const g of groups) {
        if (!g.items.length) continue;
        const owned = g.items.filter((x) => S.isOwned(x.img)).length;
        const urls = await Promise.all(g.items.map((x) => (S.isOwned(x.img) ? S.thumbURL(x.img) : null)));
        g.items.forEach((x) => S.isOwned(x.img) && shown.push({ cid: x.c.id, img: x.img }));
        html += `<section class="tier-section">
          <div class="ts-head">${tierBadge(g.t.id, g.t.name)}<span class="ts-count">${keep.filter === 'all' ? `${owned} / ${g.items.length}` : `${g.items.length}枚`}</span></div>
          <div class="book-grid">${g.items.map((x, i) => cardTile(x.c, x.img, urls[i])).join('')}</div>
        </section>`;
      }
    } else {
      // カウンター別
      if (keep.sort === 'name') counters.sort((a, b) => a.name.localeCompare(b.name, 'ja'));
      else if (keep.sort === 'comp')
        counters.sort((a, b) => {
          const x = S.completionOf(a);
          const y = S.completionOf(b);
          return y.owned / y.total - x.owned / x.total || S.byOrder(a, b);
        });
      else counters.sort(S.byOrder);
      // いつものアイコンで並べる。押すとそのカウンターのカードが見られる
      const tiles = [];
      for (const c of counters) {
        const comp = S.completionOf(c);
        const cards = S.cardsOf(c).filter(passFilter);
        if (!cards.length) continue;
        const iconUrl = c.iconImageId ? S.imageURLSync(c.iconImageId) || (await S.imageURL(c.iconImageId)) : null;
        const p = pct(comp.owned, comp.total);
        tiles.push(`<button class="book-tile ${comp.complete ? 'complete' : ''}" data-open="${esc(c.id)}" aria-label="${esc(c.name)} ${comp.owned}/${comp.total}">
          <span class="bt-img">${iconUrl ? `<img src="${iconUrl}" alt="" loading="lazy">` : `<span class="ph" style="${placeholderStyle(c.name)}">${esc([...c.name][0] || '?')}</span>`}
            <span class="bt-own">${comp.owned}/${comp.total}</span>${comp.complete ? '<b class="comp-tag">COMPLETE</b>' : ''}</span>
          <span class="bt-text"><span class="bt-name">${esc(c.name)}</span><span class="be-bar"><i style="width:${p}%"></i></span></span>
        </button>`);
      }
      if (tiles.length) html = `<div class="book-tiles">${tiles.join('')}</div>`;
    }
    box.innerHTML =
      html ||
      `<div class="empty"><p class="empty-title">${keep.query ? '該当するカウンターがありません' : keep.filter === 'owned' ? 'まだカードを持っていません' : keep.filter === 'locked' ? '未入手のカードはありません' : 'カードがありません'}</p>${
        keep.filter === 'owned' ? '<p>ガチャを引いて集めましょう。</p>' : keep.filter === 'locked' ? '<p>全部集まっています！</p>' : ''
      }</div>`;
  }

  /** そのカウンターのカードを一覧で見る */
  async function openCounterCards(cid) {
    const c = S.counter(cid);
    if (!c) return;
    const comp = S.completionOf(c);
    const cards = S.cardsOf(c).filter(passFilter);
    const urls = await Promise.all(cards.map((img) => (S.isOwned(img) ? S.thumbURL(img) : null)));
    const list = cards.filter((img) => S.isOwned(img)).map((img) => ({ cid, img }));
    const body = h(`<div>
      <div class="bc-head"><span class="be-bar"><i style="width:${pct(comp.owned, comp.total)}%"></i></span><span class="be-num">${comp.owned} / ${comp.total}</span>${comp.complete ? '<b class="comp-tag">COMPLETE</b>' : ''}</div>
      <div class="book-grid">${cards.map((img, i) => cardTile(c, img, urls[i])).join('')}</div>
      <button class="chip-btn bc-detail" data-detail>${icon('chevR', 16)}カウンターの詳細へ</button>
    </div>`);
    const sh = openSheet({ title: c.name, body, wide: true });
    sh.el.classList.add('book-counter-sheet');
    body.addEventListener('click', (e) => {
      if (e.target.closest('[data-detail]')) {
        sh.close();
        return nav(`#/detail/${encodeURIComponent(cid)}`);
      }
      const card = e.target.closest('.book-card:not(.locked)');
      if (card) return openCardView(c, card.dataset.img, nav, list);
      if (e.target.closest('.book-card.locked')) {
        haptic();
        toast('ガチャで当てると見られます');
      }
    });
  }

  function paintAll() {
    paintSummary();
    paintTools();
    paintList();
  }

  // ---------- 操作 ----------
  el.addEventListener('click', async (e) => {
    const act = e.target.closest('[data-act]')?.dataset.act;
    if (act === 'back') return back();
    if (act === 'clear') {
      keep.query = '';
      search.value = '';
      paintTools();
      return paintList();
    }
    if (act === 'reset') {
      const ok = await confirmDialog({
        title: '図鑑をリセットしますか？',
        message: '集めたカードがすべて未入手に戻り、引いた履歴も消えます。カウントの記録や画像は消えません。',
        ok: 'リセット',
        danger: true,
      });
      if (ok) {
        await S.resetCollection();
        toast('図鑑をリセットしました');
      }
      return;
    }
    const v = e.target.closest('[data-view]');
    if (v) {
      keep.view = v.dataset.view;
      haptic();
      paintTools();
      return paintList();
    }
    const f = e.target.closest('[data-filter]');
    if (f) {
      keep.filter = f.dataset.filter;
      haptic();
      paintTools();
      return paintList();
    }
    const open = e.target.closest('[data-open]');
    if (open) {
      haptic();
      return openCounterCards(open.dataset.open);
    }
    const card = e.target.closest('.book-card:not(.locked)');
    if (card) {
      const c = S.counter(card.dataset.cid);
      if (c) openCardView(c, card.dataset.img, nav, shown);
    } else if (e.target.closest('.book-card.locked')) {
      haptic();
      toast('ガチャで当てると見られます');
    }
  });

  $('.book-sort select', el).addEventListener('change', (e) => {
    keep.sort = e.target.value;
    paintList();
  });
  let qTimer;
  search.addEventListener('input', () => {
    keep.query = search.value;
    $('[data-act="clear"]', el).hidden = !keep.query;
    clearTimeout(qTimer);
    qTimer = setTimeout(paintList, 150);
  });

  const unsub = S.subscribe((ev) => {
    if (ev.type === 'counters' || ev.type === 'gacha' || ev.type === 'settings') paintAll();
  });
  paintAll();
  return {
    destroy() {
      unsub();
      $$('.book-view').forEach((o) => o.remove());
    },
  };
}
