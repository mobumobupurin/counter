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
  let filter = 'all'; // 表示するレア度
  let undoStack = []; // [{changes:[{cid, img, prev}]}]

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
          <div class="paint-top">
            <p class="paint-hint">レア度を選んで、画像をタップ。<b>長押しのまま指をすべらせる</b>とまとめて塗れます</p>
            <button class="chip-btn undo-btn" data-undo disabled>${icon('undo', 15)}元に戻す</button>
          </div>
          <div class="paint-chips"></div>
        </div>
        <label class="search small">${icon('search', 16)}<input type="search" placeholder="カウンター名で検索" autocomplete="off"></label>
        <div class="assign-filter" role="group" aria-label="表示するレア度"></div>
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

  function paintFilter() {
    const counts = { all: 0, off: 0 };
    for (const t of S.tiers()) counts[t.id] = 0;
    for (const c of S.counters())
      for (const id of S.imagesOf(c)) {
        counts.all++;
        counts[S.rarityOf(c, id)] = (counts[S.rarityOf(c, id)] || 0) + 1;
      }
    $('.assign-filter', el).innerHTML = ['all', ...S.tiers().map((t) => t.id), 'off']
      .map((id) => `<button class="af-chip ${filter === id ? 'on' : ''}" data-filter="${id}">${id === 'all' ? '<span class="af-all">すべて</span>' : tierBadge(id, undefined, 'mini')}<em>${counts[id] || 0}</em></button>`)
      .join('');
  }

  async function paintAssign() {
    paintFilter();
    const box = $('.assign-list', el);
    const q = query.trim().toLowerCase();
    const list = [...S.counters()].sort(S.byOrder).filter((c) => !q || c.name.toLowerCase().includes(q));
    const shown = (c) => S.imagesOf(c).filter((id) => filter === 'all' || S.rarityOf(c, id) === filter);
    const withImgs = list.filter((c) => shown(c).length);
    if (!withImgs.length) {
      box.innerHTML = `<p class="muted pad center">${!S.counters().length ? 'まだカウンターがありません' : filter !== 'all' ? 'このレア度の画像はありません' : '該当するカウンターがありません'}</p>`;
      return;
    }
    const html = [];
    for (const c of withImgs) {
      const imgs = shown(c);
      const urls = await Promise.all(imgs.map((id) => S.thumbURL(id)));
      html.push(`<div class="assign-group card-panel" data-cid="${esc(c.id)}">
        <div class="assign-head"><span class="assign-name">${esc(c.name)}</span>
          <button class="text-btn small" data-all>まとめて ${tierBadge(paint, undefined, 'mini')} にする</button></div>
        <div class="assign-grid">
          ${imgs
            .map((id, i) => {
              const r = S.rarityOf(c, id);
              return `<button class="assign-item t-${r} ${r === 'off' ? 'is-off' : ''}" data-img="${esc(id)}"><img src="${urls[i] || ''}" alt="" loading="lazy" draggable="false">${tierBadge(r, undefined, 'mini')}</button>`;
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
    const f = e.target.closest('[data-filter]');
    if (f) {
      filter = f.dataset.filter;
      haptic();
      paintAssign();
      return;
    }
    if (e.target.closest('[data-undo]')) return undo();
    const item = e.target.closest('.assign-item');
    if (item) {
      if (Date.now() - strokeEnded < 400) return; // なぞり塗りの直後のクリックは無視
      haptic();
      const ch = applyLocal(item);
      if (ch) await commit([ch]);
      return;
    }
    const all = e.target.closest('[data-all]');
    if (all) {
      const grp = all.closest('[data-cid]');
      const c = S.counter(grp.dataset.cid);
      const changes = S.imagesOf(c)
        .filter((id) => S.rarityOf(c, id) !== paint)
        .map((id) => ({ cid: c.id, img: id, prev: S.rarityOf(c, id) }));
      haptic();
      if (changes.length) await commit(changes);
      toast(`「${c.name}」の画像をすべて ${paint === 'off' ? '除外' : S.tierName(paint)} にしました`);
      paintAssign();
    }
  });

  /** 画像1枚の見た目をすぐ変える。変わったら {cid,img,prev} を返す */
  function applyLocal(item) {
    const cid = item.closest('[data-cid]').dataset.cid;
    const c = S.counter(cid);
    const img = item.dataset.img;
    const prev = S.rarityOf(c, img);
    item.animate([{ transform: 'scale(.88)' }, { transform: 'scale(1)' }], { duration: 180, easing: 'ease-out' });
    if (prev === paint) return null;
    item.querySelector('.tier-badge').outerHTML = tierBadge(paint, undefined, 'mini');
    item.className = `assign-item t-${paint} ${paint === 'off' ? 'is-off' : ''}`;
    return { cid, img, prev };
  }

  /** 変更を保存して、元に戻せるように記録する */
  async function commit(changes) {
    const byCid = new Map();
    for (const ch of changes) {
      if (!byCid.has(ch.cid)) byCid.set(ch.cid, []);
      byCid.get(ch.cid).push(ch.img);
    }
    for (const [cid, imgs] of byCid) await S.setRarity(cid, imgs, paint);
    undoStack.push(changes);
    if (undoStack.length > 30) undoStack.shift();
    $('[data-undo]', el).disabled = false;
    paintTiers();
    paintFilter();
  }

  async function undo() {
    const changes = undoStack.pop();
    if (!changes) return;
    for (const ch of changes) await S.setRarity(ch.cid, ch.img, ch.prev);
    $('[data-undo]', el).disabled = !undoStack.length;
    haptic();
    toast(`${changes.length}枚を元に戻しました`);
    paintTiers();
    paintAssign();
  }

  // ---------- 長押しして指をすべらせると、なぞった画像をまとめて塗る ----------
  const HOLD_MS = 220;
  let stroke = null; // {changes, done:Set, pointerId}
  let holdTimer = null;
  let startPt = null;
  let strokeEnded = 0;
  const list = $('.assign-list', el);
  list.addEventListener('contextmenu', (e) => e.preventDefault());
  list.addEventListener('pointerdown', (e) => {
    const item = e.target.closest('.assign-item');
    if (!item || stroke) return;
    startPt = { x: e.clientX, y: e.clientY, id: e.pointerId, item };
    clearTimeout(holdTimer);
    holdTimer = setTimeout(() => beginStroke(startPt), e.pointerType === 'mouse' ? 120 : HOLD_MS);
  });
  function beginStroke(sp) {
    if (!sp) return;
    stroke = { changes: [], done: new Set(), pointerId: sp.id };
    el.classList.add('painting');
    haptic('strong');
    paintOver(sp.item);
  }
  function paintOver(item) {
    if (!item || stroke.done.has(item)) return;
    stroke.done.add(item);
    const ch = applyLocal(item);
    if (ch) {
      stroke.changes.push(ch);
      haptic('light');
    }
  }
  const onMove = (e) => {
    if (!stroke) {
      if (startPt && Math.hypot(e.clientX - startPt.x, e.clientY - startPt.y) > 8) {
        clearTimeout(holdTimer); // すぐ動かした → スクロール
        startPt = null;
      }
      return;
    }
    if (e.pointerId !== stroke.pointerId) return;
    e.preventDefault();
    paintOver(document.elementFromPoint(e.clientX, e.clientY)?.closest('.assign-list .assign-item'));
  };
  const onUp = async () => {
    clearTimeout(holdTimer);
    startPt = null;
    if (!stroke) return;
    const s = stroke;
    stroke = null;
    strokeEnded = Date.now();
    el.classList.remove('painting');
    if (s.changes.length) {
      await commit(s.changes);
      if (s.changes.length > 1) toast(`${s.changes.length}枚を ${paint === 'off' ? '除外' : S.tierName(paint)} にしました`);
    }
  };
  // なぞっている間は画面がスクロールしないようにする（iOS）
  const blockTouch = (e) => {
    if (stroke) e.preventDefault();
  };
  document.addEventListener('touchmove', blockTouch, { passive: false });
  window.addEventListener('pointermove', onMove, { passive: false });
  window.addEventListener('pointerup', onUp);
  window.addEventListener('pointercancel', onUp);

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
  return {
    destroy() {
      document.removeEventListener('touchmove', blockTouch);
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
    },
  };
}
