// ギャラリー画像の全画面ビューア（左右スワイプで切り替え）
import * as S from '../store.js';
import { h, $ } from '../util.js';
import { icon } from '../icons.js';
import { confirmDialog, toast, openSheet } from '../ui.js';
import { tierBadge } from './gachaSetup.js';
import { haptic } from '../feedback.js';
import { openCropper, ALL_ASPECTS } from './cropper.js';

/**
 * @param {string} cid カウンターID
 * @param {number} startIndex 表示するギャラリー画像の位置
 */
export function openViewer(cid, startIndex = 0) {
  let index = startIndex;
  const root = h(`
    <div class="viewer" role="dialog" aria-modal="true" aria-label="画像ビューア">
      <div class="viewer-stage"><img alt=""></div>
      <header class="viewer-top">
        <button class="icon-btn glass" data-v="close" aria-label="閉じる">${icon('x', 20)}</button>
        <span class="viewer-count"></span>
        <span class="viewer-spacer"></span>
      </header>
      <footer class="viewer-bar">
        <button data-v="rarity"><span class="vb-tier"></span><span>レア度</span></button>
        <button data-v="crop">${icon('crop', 20)}<span>切り取り</span></button>
        <button data-v="first">${icon('star', 20)}<span>先頭にする</span></button>
        <button data-v="delete" class="danger">${icon('trash', 20)}<span>削除</span></button>
      </footer>
      <button class="viewer-nav prev" data-v="prev" aria-label="前の画像">${icon('chevL', 28)}</button>
      <button class="viewer-nav next" data-v="next" aria-label="次の画像">${icon('chevR', 28)}</button>
    </div>`);
  const img = $('img', root);

  const list = () => S.counter(cid)?.gallery || [];

  async function paint(dir = 0) {
    const ids = list();
    if (!ids.length) return close();
    index = (index + ids.length) % ids.length;
    $('.viewer-count', root).textContent = `${index + 1} / ${ids.length}`;
    root.classList.toggle('single', ids.length < 2);
    $('.vb-tier', root).innerHTML = tierBadge(S.rarityOf(S.counter(cid), ids[index]), undefined, 'mini');
    const url = await S.imageURL(ids[index]);
    img.src = url || '';
    if (dir) img.animate([{ opacity: 0.2, transform: `translateX(${dir * 30}px)` }, { opacity: 1, transform: 'none' }], { duration: 200, easing: 'ease-out' });
  }

  function close() {
    root.classList.remove('open');
    document.removeEventListener('keydown', onKey);
    setTimeout(() => root.remove(), 200);
  }

  function onKey(e) {
    if (e.key === 'Escape') close();
    if (e.key === 'ArrowLeft') (index--, paint(-1));
    if (e.key === 'ArrowRight') (index++, paint(1));
  }

  root.addEventListener('click', async (e) => {
    const v = e.target.closest('[data-v]')?.dataset.v;
    if (v === 'close') close();
    if (v === 'prev') (index--, paint(-1));
    if (v === 'next') (index++, paint(1));
    if (v === 'first') {
      const ids = list();
      const id = ids[index];
      await S.setGallery(cid, [id, ...ids.filter((x) => x !== id)]);
      index = 0;
      paint();
      toast('先頭に移動しました');
    }
    if (v === 'rarity') {
      const id = list()[index];
      const cur = S.rarityOf(S.counter(cid), id);
      const body = document.createElement('div');
      body.className = 'rarity-pick';
      body.innerHTML = [...S.tiers().map((t) => t.id), 'off']
        .map((t) => `<button class="rp-chip ${t === cur ? 'on' : ''}" data-t="${t}">${tierBadge(t)}</button>`)
        .join('') + '<p class="field-note">ガチャで出るときのレア度です。「除外」にするとガチャに出ません。</p>';
      const sh = openSheet({ title: 'この画像のレア度', body });
      body.addEventListener('click', async (ev) => {
        const b = ev.target.closest('[data-t]');
        if (!b) return;
        haptic();
        await S.setRarity(cid, id, b.dataset.t);
        sh.close();
        paint();
        toast(b.dataset.t === 'off' ? 'ガチャに出ないようにしました' : `${S.tierName(b.dataset.t)} にしました`);
      });
    }
    if (v === 'crop') {
      const id = list()[index];
      const rec = await S.imageRecord(id);
      if (!rec) return;
      const res = await openCropper({
        source: rec.source || rec.blob,
        aspects: ALL_ASPECTS,
        aspect: rec.crop?.aspect,
        crop: rec.source ? rec.crop : null,
        maxSize: 1800,
        title: '画像を切り取り',
        note: '元の画像はとっておくので、あとから何度でも切り直せます',
      });
      if (!res) return;
      await S.recropImage(cid, id, res.blob, res.crop);
      paint();
      toast('切り取りました');
    }
    if (v === 'delete') {
      const ok = await confirmDialog({ title: 'この画像を削除しますか？', message: 'この操作は取り消せません。', ok: '削除', danger: true });
      if (!ok) return;
      await S.removeGalleryImage(cid, list()[index]);
      paint();
    }
  });

  // スワイプで前後へ、下へスワイプで閉じる
  let sx = null;
  let sy = null;
  const stage = $('.viewer-stage', root);
  stage.addEventListener('pointerdown', (e) => {
    sx = e.clientX;
    sy = e.clientY;
  });
  stage.addEventListener('pointerup', (e) => {
    if (sx === null) return;
    const dx = e.clientX - sx;
    const dy = e.clientY - sy;
    sx = sy = null;
    if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy)) {
      index += dx < 0 ? 1 : -1;
      paint(dx < 0 ? 1 : -1);
    } else if (dy > 90) close();
  });

  document.addEventListener('keydown', onKey);
  document.body.appendChild(root);
  requestAnimationFrame(() => root.classList.add('open'));
  paint();
}
