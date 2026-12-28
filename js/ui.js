// シート・ダイアログ・トーストなどの共通UI
import { h, esc } from './util.js';
import { icon } from './icons.js';

const stack = [];

/**
 * シート（スマホは下から、iPadは中央）を開く
 * @param {{title?:string, body:HTMLElement|string, left?:string, right?:string, onLeft?:Function, onRight?:Function, onClose?:Function, wide?:boolean}} o
 */
export function openSheet(o) {
  const root = h(`
    <div class="sheet-root" role="dialog" aria-modal="true">
      <div class="sheet-backdrop"></div>
      <div class="sheet ${o.wide ? 'wide' : ''}">
        <div class="sheet-grabber"></div>
        <header class="sheet-head">
          <div class="sheet-side">${o.left ? `<button class="text-btn" data-sheet="left">${esc(o.left)}</button>` : ''}</div>
          <h2 class="sheet-title">${esc(o.title || '')}</h2>
          <div class="sheet-side right">${
            o.right
              ? `<button class="text-btn strong" data-sheet="right">${esc(o.right)}</button>`
              : `<button class="icon-btn subtle" data-sheet="close" aria-label="閉じる">${icon('x', 18)}</button>`
          }</div>
        </header>
        <div class="sheet-body"></div>
      </div>
    </div>`);
  const body = root.querySelector('.sheet-body');
  if (typeof o.body === 'string') body.innerHTML = o.body;
  else if (o.body) body.appendChild(o.body);

  let closed = false;
  const api = {
    el: root,
    body,
    close(result) {
      if (closed) return;
      closed = true;
      root.classList.remove('open');
      const i = stack.indexOf(api);
      if (i >= 0) stack.splice(i, 1);
      setTimeout(() => root.remove(), 220);
      o.onClose?.(result);
    },
  };
  root.querySelector('.sheet-backdrop').addEventListener('click', () => api.close());
  enableSheetDrag(root, () => (o.onLeft && o.left ? o.onLeft(api) : api.close()));
  root.addEventListener('click', async (e) => {
    const b = e.target.closest('[data-sheet]');
    if (!b) return;
    const k = b.dataset.sheet;
    if (k === 'close') api.close();
    if (k === 'left') (o.onLeft ? o.onLeft(api) : api.close());
    if (k === 'right') {
      if (o.onRight) {
        b.disabled = true;
        try {
          await o.onRight(api);
        } finally {
          b.disabled = false;
        }
      } else api.close();
    }
  });
  document.body.appendChild(root);
  stack.push(api);
  requestAnimationFrame(() => requestAnimationFrame(() => root.classList.add('open')));
  return api;
}

/** シートの上の部分（つまみ・タイトル）を下へスワイプして閉じる */
function enableSheetDrag(root, onDismiss) {
  const sheet = root.querySelector('.sheet');
  const handle = [root.querySelector('.sheet-grabber'), root.querySelector('.sheet-head')];
  let st = null;
  const down = (e) => {
    if (e.target.closest('button, input, select, textarea, a')) return;
    // iPad などで画面中央に出るシートは対象外（つまみも出ない）
    if (matchMedia('(min-width: 700px) and (min-height: 500px)').matches) return;
    st = { y: e.clientY, t: performance.now(), id: e.pointerId, dy: 0 };
    sheet.style.transition = 'none';
  };
  const move = (e) => {
    if (!st || e.pointerId !== st.id) return;
    st.dy = Math.max(0, e.clientY - st.y);
    sheet.style.transform = `translateY(${st.dy}px)`;
  };
  const up = (e) => {
    if (!st || (e && e.pointerId !== st.id)) return;
    const { dy, t } = st;
    st = null;
    sheet.style.transition = '';
    const v = dy / Math.max(1, performance.now() - t);
    if (dy > Math.min(140, sheet.offsetHeight * 0.25) || (v > 0.6 && dy > 30)) {
      sheet.style.transform = '';
      onDismiss();
    } else sheet.style.transform = '';
  };
  for (const hnd of handle) {
    if (!hnd) continue;
    hnd.style.touchAction = 'none';
    hnd.addEventListener('pointerdown', down);
  }
  // 中身の部分も、いちばん上までスクロールしてある状態で下へスワイプしたら閉じる（iPhone のシートと同じ）
  const body = root.querySelector('.sheet-body');
  let bt = null;
  body.addEventListener(
    'touchstart',
    (e) => {
      if (e.touches.length !== 1 || matchMedia('(min-width: 700px) and (min-height: 500px)').matches) return;
      // ドラッグ操作がある部品の上では使わない
      if (e.target.closest('.cropper, .gorder-grid, .assign-grid, input, textarea, select')) return;
      const t = e.touches[0];
      bt = { x: t.clientX, y: t.clientY, t: performance.now(), dy: 0, active: false, top: body.scrollTop <= 0 };
    },
    { passive: true }
  );
  body.addEventListener(
    'touchmove',
    (e) => {
      if (!bt) return;
      const t = e.touches[0];
      const dx = t.clientX - bt.x;
      const dy = t.clientY - bt.y;
      if (!bt.active) {
        // 上端にいて、下向きにまっすぐ動かしたときだけ
        if (!bt.top || dy < 6 || Math.abs(dx) > Math.abs(dy) || body.scrollTop > 0) {
          if (Math.abs(dy) > 6 || Math.abs(dx) > 6) bt = null;
          return;
        }
        bt.active = true;
        sheet.style.transition = 'none';
      }
      e.preventDefault();
      bt.dy = Math.max(0, dy);
      sheet.style.transform = `translateY(${bt.dy}px)`;
    },
    { passive: false }
  );
  const bend = () => {
    if (!bt) return;
    const b = bt;
    bt = null;
    if (!b.active) return;
    sheet.style.transition = '';
    sheet.style.transform = '';
    const v = b.dy / Math.max(1, performance.now() - b.t);
    if (b.dy > Math.min(140, sheet.offsetHeight * 0.25) || (v > 0.6 && b.dy > 30)) onDismiss();
  };
  body.addEventListener('touchend', bend);
  body.addEventListener('touchcancel', bend);
  window.addEventListener('pointermove', move);
  window.addEventListener('pointerup', up);
  window.addEventListener('pointercancel', up);
  new MutationObserver((_, obs) => {
    if (!root.isConnected) {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', up);
      obs.disconnect();
    }
  }).observe(document.body, { childList: true });
}

// iPad のキーボード：Esc で一番上のシートを閉じる
document.addEventListener('keydown', (e) => {
  if (e.key !== 'Escape' || !stack.length) return;
  if (document.querySelector('.dialog-root')) return;
  stack[stack.length - 1].close();
});

export function closeAllSheets() {
  for (const s of [...stack]) s.close();
}
export function hasOpenSheet() {
  return stack.length > 0;
}

/** 確認ダイアログ */
export function confirmDialog({ title, message, ok = 'OK', cancel = 'キャンセル', danger = false }) {
  return new Promise((resolve) => {
    const root = h(`
      <div class="dialog-root" role="alertdialog" aria-modal="true">
        <div class="dialog">
          <h3>${esc(title)}</h3>
          ${message ? `<p>${esc(message).replace(/\n/g, '<br>')}</p>` : ''}
          <div class="dialog-actions">
            <button class="dlg-btn" data-r="0">${esc(cancel)}</button>
            <button class="dlg-btn ${danger ? 'danger' : 'strong'}" data-r="1">${esc(ok)}</button>
          </div>
        </div>
      </div>`);
    root.addEventListener('click', (e) => {
      const b = e.target.closest('[data-r]');
      if (!b && e.target !== root) return;
      const r = b ? b.dataset.r === '1' : false;
      root.classList.remove('open');
      setTimeout(() => root.remove(), 180);
      resolve(r);
    });
    document.body.appendChild(root);
    requestAnimationFrame(() => root.classList.add('open'));
  });
}

let toastTimer;
export function toast(msg) {
  let el = document.querySelector('.toast');
  if (!el) {
    el = h('<div class="toast" role="status"></div>');
    document.body.appendChild(el);
  }
  el.textContent = msg;
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), 2200);
}

/** 押したボタンを一瞬縮小 */
export function pressAnim(el) {
  if (!el) return;
  el.classList.remove('pressed');
  void el.offsetWidth;
  el.classList.add('pressed');
}

/** 数字を一瞬拡大して戻す */
export function popAnim(el) {
  if (!el) return;
  el.classList.remove('pop');
  void el.offsetWidth;
  el.classList.add('pop');
}

/** 順位バッジ（1〜3位はメダル） */
export function rankBadge(rank) {
  if (!rank) return '';
  const cls = rank === 1 ? 'gold' : rank === 2 ? 'silver' : rank === 3 ? 'bronze' : 'plain';
  return `<span class="rank ${cls}" aria-label="${rank}位">${rank}</span>`;
}

/** 画像が無いときのプレースホルダ */
export function placeholderStyle(name) {
  let hsh = 0;
  for (const ch of String(name)) hsh = (hsh * 31 + ch.codePointAt(0)) >>> 0;
  const hue = hsh % 360;
  return `background:linear-gradient(135deg,hsl(${hue} 70% 62%),hsl(${(hue + 40) % 360} 70% 45%));`;
}


/** ナイト限定：画像面に3発のインクを時間差で付着させる（記録・操作には触れない） */
export function inkBurst(target) {
  if (!target || document.documentElement.dataset.skin !== 'night' ||
      window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;

  const ns = 'http://www.w3.org/2000/svg';
  const make = (tag, attrs) => {
    const node = document.createElementNS(ns, tag);
    for (const [key, value] of Object.entries(attrs)) node.setAttribute(key, String(value));
    return node;
  };
  const random = (min, max) => min + Math.random() * (max - min);
  const colors = ['#ffffff', '#fff9ed', '#f5f3ef'];
  const anchors = [[30, 35], [70, 25], [55, 64]];
  for (let i = anchors.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [anchors[i], anchors[j]] = [anchors[j], anchors[i]];
  }
  const colorOffset = Math.floor(Math.random() * colors.length);
  let layer = target.querySelector(':scope > .ink-layer');
  if (!layer) {
    layer = document.createElement('div');
    layer.className = 'ink-layer';
    layer.setAttribute('aria-hidden', 'true');
    // 画像の上、カウンターの数字や操作ボタンの下に描く。
    const afterImage = target.querySelector(':scope > .card-img, :scope > .strip');
    target.insertBefore(layer, afterImage ? afterImage.nextSibling : target.firstChild);
  }
  for (let i = 0; i < 3; i++) {
    // 連打しても描画要素が際限なく増えないようにする。
    while (layer.childElementCount >= 30) layer.firstElementChild.remove();
    const svg = make('svg', { viewBox: '-60 -60 120 120', class: 'ink-splat', focusable: 'false' });
    svg.style.setProperty('--ink-x', random(anchors[i][0] - 10, anchors[i][0] + 10) + '%');
    svg.style.setProperty('--ink-y', random(anchors[i][1] - 10, anchors[i][1] + 10) + '%');
    svg.style.setProperty('--ink-size', random(105, 135) + '%');
    svg.style.setProperty('--ink-rot', random(0, 360) + 'deg');
    svg.style.setProperty('--ink-delay', i * 130 + 'ms');
    svg.style.color = colors[(i + colorOffset) % colors.length];

    // 中心の液だまりから、曲がった筋と丸い滴が不規則に伸びる飛沫。
    // 同じ長さの放射線ではなく、長い筋・短い飛沫・小さな滴を混ぜる。
    const arms = Math.floor(random(8, 11));
    const step = Math.PI * 2 / arms;
    const polar = (a, r) => [Math.cos(a) * r, Math.sin(a) * r];
    const xy = p => p.map(n => n.toFixed(2)).join(' ');
    const longStart = Math.floor(random(0, arms));
    const strokes = Array.from({ length: arms }, (_, j) => {
      const a = j * step + random(-.13, .13);
      const r = random(18, 24);
      const root = random(4.5, 7.8);
      const long = j === longStart || j === (longStart + 3) % arms;
      const l = long ? random(49, 54) : random(28, 45);
      const bend = random(-7, 7);
      const neck = random(1.3, 3.2);
      const tip = random(2.6, 5.4);
      // ローカル座標：x が外へ伸びる方向、y が曲がる方向。
      const p = (x, y) => [Math.cos(a) * x - Math.sin(a) * y,
        Math.sin(a) * x + Math.cos(a) * y];
      return {
        a, start: p(r, -root), end: p(r, root),
        out: [p(r + 6, -root * .45), p(l - 13, bend - neck), p(l - 5, bend - tip)],
        cap: [p(l + 3, bend - tip), p(l + 4, bend + tip), p(l - 5, bend + tip)],
        back: [p(l - 13, bend + neck), p(r + 5, root * .55), p(r, root)]
      };
    });
    let d = 'M ' + xy(strokes[0].start);
    strokes.forEach((s, j) => {
      for (const curve of [s.out, s.cap, s.back]) d += ' C ' + curve.map(xy).join(' ');
      const next = strokes[(j + 1) % strokes.length];
      const na = j === strokes.length - 1 ? next.a + 2 * Math.PI : next.a;
      const valley = polar((s.a + na) / 2, random(17, 22));
      d += ' Q ' + xy(valley) + ' ' + xy(next.start);
    });
    svg.appendChild(make('path', { d: d + ' Z', fill: 'currentColor' }));

    // 周辺にも、飛んだ方向を感じさせる丸い滴とごく小さな点を添える。
    for (let j = 0; j < 10; j++) {
      const a = random(0, Math.PI * 2);
      const [x, y] = polar(a, random(31, 54));
      const small = j >= 6;
      svg.appendChild(make('ellipse', {
        cx: x.toFixed(2), cy: y.toFixed(2), rx: random(small ? .55 : 1.6, small ? 1.2 : 3.5).toFixed(2),
        ry: random(small ? .7 : 2.1, small ? 1.6 : 5.5).toFixed(2), fill: 'currentColor',
        transform: 'rotate(' + (a * 180 / Math.PI + 90) + ' ' + x + ' ' + y + ')'
      }));
    }
    layer.appendChild(svg);
    setTimeout(() => {
      svg.remove();
      if (!layer.childElementCount) layer.remove();
    }, 1480 + i * 130);
  }
}
