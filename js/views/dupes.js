// かぶっている画像を探す（設定から）
import * as S from '../store.js';
import { h, esc, $, $$ } from '../util.js';
import { icon } from '../icons.js';
import { openSheet, confirmDialog, toast } from '../ui.js';
import { haptic } from '../feedback.js';
import { tierBadge } from './gachaSetup.js';

const pop = (x) => {
  x -= (x >>> 1) & 0x55555555;
  x = (x & 0x33333333) + ((x >>> 2) & 0x33333333);
  return (((x + (x >>> 4)) & 0x0f0f0f0f) * 0x01010101) >>> 24;
};
const dist = (a, b) => pop((a[0] ^ b[0]) >>> 0) + pop((a[1] ^ b[1]) >>> 0);
const colorDiff = (a, b) => {
  let t = 0;
  for (let i = 0; i < a.length; i++) t += Math.abs(a[i] - b[i]);
  return t / a.length; // 0〜255 の平均の差
};
// 形の違い（64ビット中、何ビット違うまで）と、色の違い（平均の差）の両方で判定
const LEVELS = { strict: { bits: 10, color: 20 }, loose: { bits: 16, color: 30 } };
const same = (a, b, lv) => dist(a.dh, b.dh) <= lv.bits && colorDiff(a.cs, b.cs) <= lv.color;

export function openDupeFinder() {
  let level = 'strict';
  let items = []; // {cid, id, name, idx, hash}
  let groups = [];
  const selected = new Set(); // 消す画像 "cid|id"
  let cancelled = false;

  const body = h(`<div class="dupes">
    <div class="dupe-progress">
      <p class="dp-text">画像を調べています…</p>
      <div class="dp-bar"><i></i></div>
      <p class="field-note">初回は少し時間がかかります。2回目からは速くなります。</p>
    </div>
    <div class="dupe-result" hidden>
      <div class="dupe-level" role="group" aria-label="探し方">
        <button class="seg-btn" data-level="strict">同じ画像</button>
        <button class="seg-btn" data-level="loose">よく似た画像も</button>
      </div>
      <p class="dupe-summary"></p>
      <div class="dupe-groups"></div>
    </div>
  </div>`);

  const sheet = openSheet({
    title: 'かぶっている画像',
    body,
    wide: true,
    left: '閉じる',
    right: '削除',
    onRight: () => removeSelected(),
    onClose: () => (cancelled = true),
  });
  sheet.el.classList.add('dupe-sheet');
  const rightBtn = $('[data-sheet="right"]', sheet.el);
  const paintRight = () => {
    rightBtn.textContent = selected.size ? `${selected.size}枚を削除` : '削除';
    rightBtn.disabled = !selected.size;
  };
  paintRight();

  // ---------- 1) すべてのギャラリー画像の指紋を作る ----------
  (async () => {
    const list = [];
    for (const c of [...S.counters()].sort(S.byOrder)) c.gallery.forEach((id, idx) => list.push({ cid: c.id, id, name: c.name, idx }));
    const bar = $('.dp-bar i', body);
    const txt = $('.dp-text', body);
    for (let i = 0; i < list.length; i++) {
      if (cancelled) return;
      list[i].hash = await S.imageHash(list[i].id);
      if (i % 4 === 0 || i === list.length - 1) {
        bar.style.width = `${((i + 1) / list.length) * 100}%`;
        txt.textContent = `画像を調べています… ${i + 1} / ${list.length}`;
        await new Promise((r) => setTimeout(r)); // 画面を固まらせない
      }
    }
    items = list.filter((x) => x.hash);
    $('.dupe-progress', body).hidden = true;
    $('.dupe-result', body).hidden = false;
    await find();
  })();

  // ---------- 2) 近いもの同士をグループにする ----------
  async function find() {
    const lv = LEVELS[level];
    const parent = items.map((_, i) => i);
    const root = (i) => (parent[i] === i ? i : (parent[i] = root(parent[i])));
    for (let i = 0; i < items.length; i++)
      for (let j = i + 1; j < items.length; j++) if (same(items[i].hash, items[j].hash, lv)) parent[root(j)] = root(i);
    const map = new Map();
    items.forEach((it, i) => {
      const r = root(i);
      if (!map.has(r)) map.set(r, []);
      map.get(r).push(it);
    });
    groups = [...map.values()].filter((g) => g.length > 1);
    // 最初の1枚を残して、残りを「削除する」に選んでおく
    selected.clear();
    for (const g of groups) g.slice(1).forEach((it) => selected.add(`${it.cid}|${it.id}`));
    await paint();
  }

  async function paint() {
    $$('[data-level]', body).forEach((b) => b.classList.toggle('on', b.dataset.level === level));
    const box = $('.dupe-groups', body);
    if (!groups.length) {
      $('.dupe-summary', body).textContent = '';
      box.innerHTML = `<div class="dupe-empty">${icon('check', 34)}<p><b>かぶっている画像は見つかりませんでした</b></p><p class="field-note">${items.length}枚を調べました。${level === 'strict' ? '「よく似た画像も」にすると、少し違う画像も探します。' : ''}</p></div>`;
      paintRight();
      return;
    }
    $('.dupe-summary', body).innerHTML = `<b>${groups.length}組</b>見つかりました。<span>チェックした画像を削除します（各組の1枚目以外を選んであります）</span>`;
    const html = [];
    for (const [gi, g] of groups.entries()) {
      const urls = await Promise.all(g.map((it) => S.thumbURL(it.id)));
      html.push(`<div class="dupe-group card-panel">
        <p class="dg-head">${g.length}枚がかぶっています</p>
        <div class="dg-items">
          ${g
            .map((it, k) => {
              const key = `${it.cid}|${it.id}`;
              const c = S.counter(it.cid);
              const r = c ? S.rarityOf(c, it.id) : 'R';
              return `<button class="dg-item ${selected.has(key) ? 'del' : ''}" data-key="${esc(key)}">
                <span class="dg-img"><img src="${urls[k] || ''}" alt="" loading="lazy"><i class="dg-check">${icon('check', 16)}</i>${tierBadge(r, undefined, 'mini')}</span>
                <span class="dg-name">${esc(it.name)}</span>
                <span class="dg-sub">${it.idx + 1}枚目</span>
                <span class="dg-state">${selected.has(key) ? '削除する' : '残す'}</span>
              </button>`;
            })
            .join('')}
        </div>
      </div>`);
    }
    box.innerHTML = html.join('');
    paintRight();
  }

  body.addEventListener('click', async (e) => {
    const lv = e.target.closest('[data-level]');
    if (lv && lv.dataset.level !== level) {
      level = lv.dataset.level;
      haptic();
      await find();
      return;
    }
    const it = e.target.closest('[data-key]');
    if (it) {
      const k = it.dataset.key;
      if (selected.has(k)) selected.delete(k);
      else selected.add(k);
      haptic();
      it.classList.toggle('del', selected.has(k));
      $('.dg-state', it).textContent = selected.has(k) ? '削除する' : '残す';
      paintRight();
    }
  });

  async function removeSelected() {
    if (!selected.size) return;
    // 1組ぜんぶを消そうとしているときは念のため知らせる
    const allGone = groups.some((g) => g.every((it) => selected.has(`${it.cid}|${it.id}`)));
    const ok = await confirmDialog({
      title: `${selected.size}枚の画像を削除しますか？`,
      message: (allGone ? '1組すべてが選ばれている組があります（その画像は1枚も残りません）。\n' : '') + 'ギャラリーから削除します。元に戻せません。',
      ok: '削除',
      danger: true,
    });
    if (!ok) return;
    const n = selected.size;
    for (const k of selected) {
      const [cid, id] = k.split('|');
      await S.removeGalleryImage(cid, id);
    }
    items = items.filter((x) => !selected.has(`${x.cid}|${x.id}`));
    toast(`${n}枚を削除しました`);
    haptic('strong');
    await find();
  }
}
