// ガチャ設定：レア度の名前と確率、画像ごとのレア度の割り当て
import { back } from '../nav.js';
import * as S from '../store.js';
import { h, esc, $, $$, debounce } from '../util.js';
import { icon } from '../icons.js';
import { toast } from '../ui.js';
import { haptic } from '../feedback.js';

/** レア度バッジ */
export function tierBadge(id, name = S.tierName(id), size = '') {
  if (id === 'off') return `<span class="tier-badge off ${size}">除外</span>`;
  return `<span class="tier-badge t-${esc(id)} ${size}">${esc(name)}</span>`;
}

export function renderGachaSetup(root) {
  let paint = S.tiers()[2].id; // 割り当てに使うレア度（初期は SSR）
  let query = '';

  root.innerHTML = '';
  const el = h(`
    <div class="page gacha-setup">
      <header class="nav-bar">
        <button class="back-btn" data-act="back">${icon('back', 22)}<span>戻る</span></button>
        <h1 class="nav-title">ガチャ設定</h1>
        <div class="nav-spacer"></div>
      </header>

      <section class="section">
        <h2 class="section-title">レア度と確率</h2>
        <div class="card-panel tier-table"></div>
        <p class="field-note pad-x">名前は自由に変えられます。確率は合計が100%でなくても、比率に合わせて自動で調整します。画像が1枚もないレア度は出ません。</p>
      </section>

      <section class="section">
        <h2 class="section-title">画像のレア度</h2>
        <div class="paint-bar card-panel">
          <p class="paint-hint">レア度を選んでから、画像をタップして割り当てます</p>
          <div class="paint-chips"></div>
        </div>
        <label class="search small">${icon('search', 16)}<input type="search" placeholder="カウンター名で検索" autocomplete="off"></label>
        <div class="assign-list"></div>
      </section>
    </div>`);
  root.appendChild(el);

  // ---------- レア度と確率 ----------
  function paintTiers() {
    const pool = S.gachaPool();
    const eff = S.effectiveRates(pool);
    const counts = Object.fromEntries(S.tiers().map((t) => [t.id, 0]));
    for (const p of pool) counts[p.tier]++;
    const sum = S.tiers().reduce((a, t) => a + t.rate, 0);
    $('.tier-table', el).innerHTML =
      `<div class="tier-row head"><span>レア度</span><span>名前</span><span>確率</span><span>実際</span></div>` +
      S.tiers()
        .map(
          (t) => `<div class="tier-row" data-tid="${t.id}">
            ${tierBadge(t.id, t.name)}
            <input class="text-input small" data-f="name" value="${esc(t.name)}" maxlength="12" aria-label="${t.id}の名前">
            <span class="rate-in"><input class="text-input small" data-f="rate" type="number" inputmode="decimal" min="0" step="0.1" value="${t.rate}" aria-label="${t.id}の確率"><em>%</em></span>
            <span class="eff">${counts[t.id] ? `${eff[t.id].toFixed(eff[t.id] < 10 ? 1 : 0)}%<small>${counts[t.id]}枚</small>` : '<small>画像なし</small>'}</span>
          </div>`
        )
        .join('') +
      `<div class="tier-row foot"><span></span><span>合計</span><span class="${Math.abs(sum - 100) < 0.01 ? '' : 'warn'}">${+sum.toFixed(2)}%</span><span></span></div>`;
  }

  const saveTiers = debounce(async () => {
    const list = S.tiers().map((t) => {
      const row = $(`.tier-row[data-tid="${t.id}"]`, el);
      return { id: t.id, name: $('[data-f=name]', row).value, rate: parseFloat($('[data-f=rate]', row).value) || 0 };
    });
    await S.setTiers(list);
  }, 400);

  $('.tier-table', el).addEventListener('input', saveTiers);
  $('.tier-table', el).addEventListener('change', () => {
    saveTiers();
    setTimeout(() => {
      paintTiers();
      paintChips();
      paintAssign();
    }, 450);
  });

  // ---------- 画像のレア度 ----------
  function paintChips() {
    $('.paint-chips', el).innerHTML = [...S.tiers().map((t) => t.id), 'off']
      .map((id) => `<button class="paint-chip ${paint === id ? 'on' : ''}" data-paint="${id}">${tierBadge(id)}</button>`)
      .join('');
  }

  async function paintAssign() {
    const box = $('.assign-list', el);
    const q = query.trim().toLowerCase();
    const list = [...S.counters()].sort(S.byOrder).filter((c) => !q || c.name.toLowerCase().includes(q));
    const withImgs = list.filter((c) => S.imagesOf(c).length);
    if (!withImgs.length) {
      box.innerHTML = `<p class="muted pad center">${S.counters().length ? '該当するカウンターがありません' : 'まだカウンターがありません'}</p>`;
      return;
    }
    const html = [];
    for (const c of withImgs) {
      const imgs = S.imagesOf(c);
      const urls = await Promise.all(imgs.map((id) => S.thumbURL(id)));
      html.push(`<div class="assign-group card-panel" data-cid="${esc(c.id)}">
        <div class="assign-head"><span class="assign-name">${esc(c.name)}</span>
          <button class="text-btn small" data-all>まとめて ${tierBadge(paint, undefined, 'mini')} にする</button></div>
        <div class="assign-grid">
          ${imgs
            .map((id, i) => {
              const r = S.rarityOf(c, id);
              return `<button class="assign-item ${r === 'off' ? 'is-off' : ''}" data-img="${esc(id)}"><img src="${urls[i] || ''}" alt="" loading="lazy">${tierBadge(r, undefined, 'mini')}</button>`;
            })
            .join('')}
        </div>
      </div>`);
    }
    box.innerHTML = html.join('');
  }

  el.addEventListener('click', async (e) => {
    if (e.target.closest('[data-act="back"]')) return back();
    const chip = e.target.closest('[data-paint]');
    if (chip) {
      paint = chip.dataset.paint;
      haptic();
      paintChips();
      // 「まとめて」のバッジも更新
      for (const b of $$('[data-all]', el)) b.innerHTML = `まとめて ${tierBadge(paint, undefined, 'mini')} にする`;
      return;
    }
    const item = e.target.closest('.assign-item');
    if (item) {
      const cid = item.closest('[data-cid]').dataset.cid;
      haptic();
      // 押した画像だけ見た目を即更新
      item.querySelector('.tier-badge').outerHTML = tierBadge(paint, undefined, 'mini');
      item.classList.toggle('is-off', paint === 'off');
      item.animate([{ transform: 'scale(.9)' }, { transform: 'scale(1)' }], { duration: 180, easing: 'ease-out' });
      await S.setRarity(cid, item.dataset.img, paint);
      paintTiers();
      return;
    }
    const all = e.target.closest('[data-all]');
    if (all) {
      const grp = all.closest('[data-cid]');
      const c = S.counter(grp.dataset.cid);
      await S.setRarity(c.id, S.imagesOf(c), paint);
      haptic();
      toast(`「${c.name}」の画像をすべて ${paint === 'off' ? '除外' : S.tierName(paint)} にしました`);
      paintTiers();
      paintAssign();
    }
  });

  $('.search input', el).addEventListener(
    'input',
    debounce((e) => {
      query = e.target.value;
      paintAssign();
    }, 150)
  );

  paintTiers();
  paintChips();
  paintAssign();
  return {};
}
