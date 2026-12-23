// コレクション：ガチャで集めたカードだけ見られる。未入手は「？」で隠す
import * as S from '../store.js';
import { h, esc, $, $$, fmtCount } from '../util.js';
import { icon } from '../icons.js';
import { toast, pressAnim, popAnim, confirmDialog, placeholderStyle } from '../ui.js';
import { click, haptic } from '../feedback.js';
import { tierBadge } from './gachaSetup.js';
import { cardHTML, fillCard } from './gacha.js';

const keep = { showLocked: true };

export function renderGachaBook(root, nav) {
  root.innerHTML = '';
  const el = h(`
    <div class="gacha-book">
      <header class="nav-bar book-nav">
        <button class="back-btn" data-act="back">${icon('back', 22)}<span>戻る</span></button>
        <h1 class="nav-title">コレクション</h1>
        <button class="text-btn small" data-act="toggle"></button>
      </header>
      <section class="book-summary"></section>
      <button class="feed-wide" data-act="feed">${icon('swipeUp', 20)}<span>当てた画像をTikTok風に見る</span>${icon('chevR', 18)}</button>
      <div class="book-list"></div>
      <div class="book-foot"><button class="text-btn danger-text" data-act="reset">コレクションをリセット</button></div>
    </div>`);
  root.appendChild(el);

  function bar(owned, total) {
    const pct = total ? Math.floor((owned / total) * 100) : 0;
    return `<span class="be-bar"><i style="width:${pct}%"></i></span><span class="be-num">${owned} / ${total}（${pct}%）</span>`;
  }

  function paintSummary() {
    const all = S.completionAll();
    // レア度ごとの集め具合
    const per = Object.fromEntries(S.tiers().map((t) => [t.id, { owned: 0, total: 0 }]));
    for (const c of S.counters()) {
      for (const img of S.cardsOf(c)) {
        const t = S.rarityOf(c, img);
        per[t].total++;
        if (S.isOwned(img)) per[t].owned++;
      }
    }
    $('.book-summary', el).innerHTML = `
      <div class="bs-main ${all.complete ? 'complete' : ''}">
        <div class="bs-title">${all.complete ? 'ALL COMPLETE!' : 'コンプ率'}</div>
        <div class="bs-pct">${all.total ? Math.floor((all.owned / all.total) * 100) : 0}<small>%</small></div>
        <div class="book-entry static">${bar(all.owned, all.total)}</div>
        <div class="bs-sub">コンプしたカウンター ${all.completeCounters} / ${all.counters}</div>
      </div>
      <div class="bs-tiers">
        ${S.tiers()
          .filter((t) => per[t.id].total)
          .map((t) => `<span>${tierBadge(t.id, t.name, 'mini')}<em>${per[t.id].owned}/${per[t.id].total}</em></span>`)
          .join('')}
      </div>`;
    $('[data-act="toggle"]', el).textContent = keep.showLocked ? '入手済みだけ' : '未入手も表示';
  }

  async function paintList() {
    const box = $('.book-list', el);
    const list = [...S.counters()].sort(S.byOrder).filter((c) => S.cardsOf(c).length);
    if (!list.length) {
      box.innerHTML = '<div class="empty"><p class="empty-title">カードがありません</p><p>カウンターに画像を登録すると、ガチャのカードになります。</p></div>';
      return;
    }
    const parts = [];
    for (const c of list) {
      const comp = S.completionOf(c);
      const cards = S.cardsOf(c).filter((img) => keep.showLocked || S.isOwned(img));
      if (!cards.length && !keep.showLocked) continue;
      // 入手済みカードのアイコンだけ見せる（未入手のアイコン画像は隠す）
      const iconOwned = c.iconImageId && S.isOwned(c.iconImageId);
      const iconUrl = iconOwned ? S.imageURLSync(c.iconImageId) || (await S.imageURL(c.iconImageId)) : null;
      const urls = await Promise.all(cards.map((img) => (S.isOwned(img) ? S.thumbURL(img) : null)));
      parts.push(`<section class="book-group card-panel ${comp.complete ? 'complete' : ''}" data-cid="${esc(c.id)}">
        <div class="bg-head">
          <span class="bg-avatar">${iconUrl ? `<img src="${iconUrl}" alt="">` : `<span class="ph locked-ph">?</span>`}</span>
          <span class="bg-text">
            <span class="bg-name">${esc(c.name)}${comp.complete ? '<b class="comp-tag">COMPLETE</b>' : ''}</span>
            <span class="book-entry static">${bar(comp.owned, comp.total)}</span>
          </span>
        </div>
        <div class="book-grid">
          ${cards
            .map((img, i) => {
              const tier = S.rarityOf(c, img);
              const n = S.ownedCount(img);
              return n
                ? `<button class="book-card t-${esc(tier)}" data-img="${esc(img)}"><img src="${urls[i] || ''}" alt="" loading="lazy">${tierBadge(tier, undefined, 'mini')}${n > 1 ? `<span class="dup">×${n}</span>` : ''}</button>`
                : `<div class="book-card locked t-${esc(tier)}" aria-label="未入手">${tierBadge(tier, undefined, 'mini')}<span class="q">?</span></div>`;
            })
            .join('')}
        </div>
      </section>`);
    }
    box.innerHTML = parts.join('') || '<div class="empty"><p class="empty-title">まだカードを持っていません</p><p>ガチャを引いて集めましょう。</p></div>';
  }

  /** 入手済みカードを大きく表示（ここからカウントもできる） */
  function openCard(c, img) {
    const r = { c, img, tier: S.rarityOf(c, img) };
    const ov = h(`
      <div class="gacha-reveal single revealed on-top t-${esc(r.tier)} book-view">
        <div class="rv-bg"></div>
        <div class="rv-stage">${cardHTML(r)}</div>
        <div class="rv-info">
          <p class="bv-count">入手 ${S.ownedCount(img)}回</p>
          <div class="rv-actions">
            <button class="rv-btn like" data-r="like"><span class="heart">${icon('heart', 26)}</span><span>カウント</span><b class="rv-total"></b></button>
            <button class="rv-btn" data-r="close">${icon('x', 22)}<span>閉じる</span></button>
            <button class="rv-btn" data-r="detail">${icon('chevR', 22)}<span>詳細へ</span></button>
          </div>
        </div>
      </div>`);
    document.body.appendChild(ov);
    fillCard(ov, r);
    const paintTotal = () => ($('.rv-total', ov).textContent = `累計 ${fmtCount(S.total(c.id))}`);
    paintTotal();
    const close = () => {
      ov.classList.add('closing');
      setTimeout(() => ov.remove(), 200);
    };
    ov.addEventListener('click', (e) => {
      const b = e.target.closest('[data-r]');
      if (!b) {
        if (e.target.classList.contains('rv-bg')) close();
        return;
      }
      if (b.dataset.r === 'like') {
        click('up');
        haptic();
        pressAnim($('.heart', b));
        S.increment(c.id).catch(() => toast('保存に失敗しました'));
        paintTotal();
        popAnim($('.rv-total', ov));
      } else if (b.dataset.r === 'detail') {
        close();
        nav(`#/detail/${encodeURIComponent(c.id)}`);
      } else close();
    });
  }

  el.addEventListener('click', async (e) => {
    const act = e.target.closest('[data-act]')?.dataset.act;
    if (act === 'back') return history.back();
    if (act === 'feed') return nav('#/gacha-feed');
    if (act === 'toggle') {
      keep.showLocked = !keep.showLocked;
      paintSummary();
      paintList();
      return;
    }
    if (act === 'reset') {
      const ok = await confirmDialog({
        title: 'コレクションをリセットしますか？',
        message: '集めたカードがすべて未入手に戻ります。カウントの記録や画像は消えません。',
        ok: 'リセット',
        danger: true,
      });
      if (ok) {
        await S.resetCollection();
        toast('コレクションをリセットしました');
      }
      return;
    }
    const card = e.target.closest('.book-card:not(.locked)');
    if (card) {
      const c = S.counter(card.closest('[data-cid]').dataset.cid);
      if (c) openCard(c, card.dataset.img);
    } else if (e.target.closest('.book-card.locked')) {
      haptic();
      toast('ガチャで当てると見られます');
    }
  });

  const unsub = S.subscribe((ev) => {
    if (ev.type === 'counters' || ev.type === 'gacha' || ev.type === 'settings') {
      paintSummary();
      paintList();
    }
  });
  paintSummary();
  paintList();
  return {
    destroy() {
      unsub();
      $$('.book-view').forEach((o) => o.remove());
    },
  };
}
