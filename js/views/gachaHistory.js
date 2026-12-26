// ガチャの「履歴」タブ：引いたカードを新しい順に一覧
import { back } from '../nav.js';
import * as S from '../store.js';
import { h, esc, $ } from '../util.js';
import { icon } from '../icons.js';
import { tierBadge } from './gachaSetup.js';
import { tabBarHTML, bindTabBar } from './tabs.js';
import { openCardView } from './gachaBook.js';

function fmtTime(t) {
  const d = new Date(t);
  const now = new Date();
  const hm = `${d.getHours()}:${String(d.getMinutes()).padStart(2, '0')}`;
  const sameDay = d.toDateString() === now.toDateString();
  const y = new Date(now);
  y.setDate(now.getDate() - 1);
  if (sameDay) return `今日 ${hm}`;
  if (d.toDateString() === y.toDateString()) return `昨日 ${hm}`;
  return `${d.getFullYear() === now.getFullYear() ? '' : `${d.getFullYear()}/`}${d.getMonth() + 1}/${d.getDate()} ${hm}`;
}

export function renderGachaHistory(root, nav) {
  root.innerHTML = '';
  const el = h(`
    <div class="gacha-book gacha-history">
      <header class="nav-bar book-nav">
        <button class="back-btn" data-act="back">${icon('back', 22)}<span>ホーム</span></button>
        <h1 class="nav-title">引いた履歴</h1>
        <div class="nav-spacer"></div>
      </header>
      <section class="hist-summary"></section>
      <div class="hist-list"></div>
      ${tabBarHTML('gacha-history')}
    </div>`);
  root.appendChild(el);
  bindTabBar(el);

  async function paint() {
    const hist = S.settings().gachaHistory.filter((x) => S.counter(x.cid));
    // 集計
    const total = S.settings().gachaHistory.length;
    const byTier = Object.fromEntries(S.tiers().map((t) => [t.id, 0]));
    for (const x of hist) if (x.tier in byTier) byTier[x.tier]++;
    $('.hist-summary', el).innerHTML = total
      ? `<div class="hs-total">これまで <b>${total}</b> 枚${total >= 500 ? '（最新500件まで表示）' : ''}</div>
         <div class="bs-tiers">${S.tiers()
           .filter((t) => byTier[t.id])
           .map((t) => `<span>${tierBadge(t.id, t.name, 'mini')}<em>${byTier[t.id]}</em></span>`)
           .join('')}</div>`
      : '';
    const box = $('.hist-list', el);
    if (!hist.length) {
      box.innerHTML = `<div class="empty"><div class="empty-icon">${icon('clock', 40)}</div><p class="empty-title">まだ引いていません</p><p>ガチャを引くと、ここに新しい順で残ります。</p><button class="primary-btn" data-act="to-gacha">ガチャを引く</button></div>`;
      return;
    }
    // 同じ回（1回 or 10連）ごとにまとめる
    const groups = [];
    for (const x of hist) {
      const g = groups[groups.length - 1];
      if (g && g.t === x.t) g.items.push(x);
      else groups.push({ t: x.t, n: x.n || 1, items: [x] });
    }
    const parts = [];
    for (const g of groups) {
      const urls = await Promise.all(g.items.map((x) => S.thumbURL(x.img)));
      parts.push(`<section class="hist-group">
        <div class="hg-head"><span class="hg-kind">${g.n >= 10 ? '10連' : '1回'}</span><span class="hg-time">${fmtTime(g.t)}</span></div>
        <div class="hg-row ${g.items.length > 1 ? 'multi' : ''}">
          ${g.items
            .map((x, i) => {
              const c = S.counter(x.cid);
              const owned = S.isOwned(x.img); // リセット後は見えない
              return `<button class="hist-card t-${esc(x.tier)} ${owned ? '' : 'locked'}" data-cid="${esc(x.cid)}" data-img="${esc(x.img)}">
                ${owned && urls[i] ? `<img src="${urls[i]}" alt="" loading="lazy">` : '<span class="q">?</span>'}
                ${tierBadge(x.tier, undefined, 'mini')}
                ${x.isNew ? '<span class="hc-new">NEW</span>' : ''}
                <span class="hc-name">${esc(c.name)}</span>
              </button>`;
            })
            .join('')}
        </div>
      </section>`);
    }
    box.innerHTML = parts.join('');
  }

  el.addEventListener('click', (e) => {
    const act = e.target.closest('[data-act]')?.dataset.act;
    if (act === 'back') return back();
    if (act === 'to-gacha') return location.replace('#/gacha');
    const card = e.target.closest('.hist-card:not(.locked)');
    if (card) {
      const c = S.counter(card.dataset.cid);
      // 履歴に出ている入手済みカードを、左右で順に見られるようにする
      const list = [...el.querySelectorAll('.hist-card:not(.locked)')].map((b) => ({ cid: b.dataset.cid, img: b.dataset.img }));
      const uniq = list.filter((x, i) => list.findIndex((y) => y.img === x.img) === i);
      if (c) openCardView(c, card.dataset.img, nav, uniq);
    }
  });

  const unsub = S.subscribe((ev) => {
    if (ev.type === 'counters' || (ev.type === 'settings' && (ev.key === 'gachaHistory' || ev.key === 'gachaOwned' || ev.key === 'gachaTiers'))) paint();
  });
  paint();
  return {
    destroy() {
      unsub();
      document.querySelectorAll('.book-view').forEach((o) => o.remove());
    },
  };
}
