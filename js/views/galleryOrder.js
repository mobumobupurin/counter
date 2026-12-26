// ギャラリー画像の並び替え（長押ししてドラッグ）
import * as S from '../store.js';
import { h, $, $$ } from '../util.js';
import { openSheet, toast } from '../ui.js';
import { haptic } from '../feedback.js';

const HOLD_MS = 160; // 指の場合、この時間押してからドラッグ開始（すぐ動かすとスクロール）

export async function openGalleryOrder(cid) {
  const c = S.counter(cid);
  if (!c || c.gallery.length < 2) return;
  let order = [...c.gallery];
  const urls = new Map(await Promise.all(order.map(async (id) => [id, await S.thumbURL(id)])));

  const body = h(`<div class="gorder">
    <p class="hint">長押ししてドラッグすると、順番を入れ替えられます。<br>この順番でランダム画面や図鑑に並びます。</p>
    <div class="gorder-grid"></div>
    <div class="gorder-quick">
      <button class="chip-btn" data-q="reverse">逆順にする</button>
      <button class="chip-btn" data-q="newest">新しい順</button>
      <button class="chip-btn" data-q="oldest">古い順</button>
    </div>
  </div>`);
  const grid = $('.gorder-grid', body);
  const initial = [...c.gallery]; // 追加した順（古い順）
  const paint = () => {
    grid.innerHTML = order
      .map((id, i) => `<div class="go-item" data-id="${id}"><img src="${urls.get(id) || ''}" alt="" draggable="false"><b class="go-num">${i + 1}</b></div>`)
      .join('');
  };
  const renumber = () => $$('.go-item', grid).forEach((it, i) => ($('.go-num', it).textContent = i + 1));
  paint();

  const sheet = openSheet({
    title: '画像の並び替え',
    body,
    wide: true,
    left: 'キャンセル',
    right: '完了',
    onRight: async (s) => {
      const changed = order.some((id, i) => id !== c.gallery[i]);
      if (changed) {
        await S.setGallery(cid, order);
        toast('並び順を保存しました');
      }
      s.close();
    },
    onClose: cleanup,
  });
  sheet.el.classList.add('gorder-sheet');
  const scroller = sheet.body;

  body.addEventListener('click', (e) => {
    const q = e.target.closest('[data-q]')?.dataset.q;
    if (!q) return;
    if (q === 'reverse') order.reverse();
    // 追加した順を元に並べる
    if (q === 'oldest') order = initial.filter((id) => order.includes(id));
    if (q === 'newest') order = initial.filter((id) => order.includes(id)).reverse();
    haptic();
    paint();
  });

  // ---------- ドラッグ ----------
  let drag = null;
  let start = null;
  let holdTimer = null;
  let lastPoint = null;
  let raf = null;

  const blockTouch = (e) => {
    if (drag) e.preventDefault();
  };
  document.addEventListener('touchmove', blockTouch, { passive: false });
  grid.addEventListener('contextmenu', (e) => e.preventDefault());

  grid.addEventListener('pointerdown', (e) => {
    const item = e.target.closest('.go-item');
    if (!item || drag) return;
    start = { x: e.clientX, y: e.clientY, item, pointerId: e.pointerId };
    clearTimeout(holdTimer);
    holdTimer = setTimeout(() => begin(start, e.clientX, e.clientY), e.pointerType === 'mouse' ? 0 : HOLD_MS);
  });
  window.addEventListener('pointermove', onMove, { passive: false });
  window.addEventListener('pointerup', onUp);
  window.addEventListener('pointercancel', onUp);

  function begin(s, x, y) {
    if (!s) return;
    const item = s.item;
    const r = item.getBoundingClientRect();
    const ghost = item.cloneNode(true);
    ghost.classList.add('drag-ghost', 'go-ghost');
    Object.assign(ghost.style, { width: r.width + 'px', height: r.height + 'px', left: r.left + 'px', top: r.top + 'px' });
    document.body.appendChild(ghost);
    item.classList.add('drag-source');
    drag = { id: item.dataset.id, item, ghost, offX: x - r.left, offY: y - r.top, pointerId: s.pointerId };
    lastPoint = { x, y };
    haptic();
    autoScroll();
  }
  function onMove(e) {
    if (!drag) {
      if (start && Math.hypot(e.clientX - start.x, e.clientY - start.y) > 8) {
        clearTimeout(holdTimer);
        start = null;
      }
      return;
    }
    if (e.pointerId !== drag.pointerId) return;
    e.preventDefault();
    lastPoint = { x: e.clientX, y: e.clientY };
    drag.ghost.style.left = lastPoint.x - drag.offX + 'px';
    drag.ghost.style.top = lastPoint.y - drag.offY + 'px';
    hitTest();
  }
  function hitTest() {
    const under = document.elementFromPoint(lastPoint.x, lastPoint.y)?.closest('.gorder-grid .go-item');
    if (!under || under === drag.item) return;
    const from = order.indexOf(drag.id);
    const to = order.indexOf(under.dataset.id);
    if (from < 0 || to < 0) return;
    const items = $$('.go-item', grid);
    const first = new Map(items.map((it) => [it, it.getBoundingClientRect()]));
    order.splice(from, 1);
    order.splice(to, 0, drag.id);
    const byId = new Map(items.map((it) => [it.dataset.id, it]));
    for (const id of order) grid.appendChild(byId.get(id));
    renumber();
    for (const [it, a] of first) {
      if (it === drag.item) continue;
      const b = it.getBoundingClientRect();
      const dx = a.left - b.left;
      const dy = a.top - b.top;
      if (dx || dy) it.animate([{ transform: `translate(${dx}px,${dy}px)` }, { transform: 'none' }], { duration: 200, easing: 'cubic-bezier(.2,.8,.2,1)' });
    }
    haptic('light');
  }
  function autoScroll() {
    cancelAnimationFrame(raf);
    const step = () => {
      if (!drag) return;
      const r = scroller.getBoundingClientRect();
      const edge = 70;
      let dy = 0;
      if (lastPoint.y < r.top + edge) dy = -Math.ceil((r.top + edge - lastPoint.y) / 6);
      else if (lastPoint.y > r.bottom - edge) dy = Math.ceil((lastPoint.y - (r.bottom - edge)) / 6);
      if (dy) {
        scroller.scrollTop += dy;
        hitTest();
      }
      raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
  }
  function onUp() {
    clearTimeout(holdTimer);
    start = null;
    if (!drag) return;
    const { item, ghost } = drag;
    const r = item.getBoundingClientRect();
    drag = null;
    cancelAnimationFrame(raf);
    ghost.classList.add('dropping');
    const anim = ghost.animate([{ left: ghost.style.left, top: ghost.style.top }, { left: r.left + 'px', top: r.top + 'px' }], {
      duration: 170,
      easing: 'ease-out',
      fill: 'forwards',
    });
    anim.onfinish = () => {
      ghost.remove();
      item.classList.remove('drag-source');
    };
  }
  function cleanup() {
    document.removeEventListener('touchmove', blockTouch);
    window.removeEventListener('pointermove', onMove);
    window.removeEventListener('pointerup', onUp);
    window.removeEventListener('pointercancel', onUp);
    cancelAnimationFrame(raf);
    $$('.go-ghost').forEach((g) => g.remove());
  }
}
