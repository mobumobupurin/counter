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
  const colors = ['#ff348a', '#b44dff', '#ff80b8'];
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
    svg.style.setProperty('--ink-size', random(55, 86) + '%');
    svg.style.setProperty('--ink-rot', random(0, 360) + 'deg');
    svg.style.setProperty('--ink-delay', i * 130 + 'ms');
    svg.style.color = colors[(i + colorOffset) % colors.length];

    // 不均一な太さ・長さのインクの筋。先端を曲線で丸める。
    const arms = Math.floor(random(8, 13));
    const points = [];
    const polar = (a, r) => [Math.cos(a) * r, Math.sin(a) * r];
    const step = Math.PI * 2 / arms;
    for (let j = 0; j < arms; j++) {
      const a = j * step + random(-.12, .12);
      const r = random(25, 48);
      const tip = a + random(-.16, .16);
      const w = random(.035, .11);
      points.push(polar(a - step * .42, random(13, 19)),
        polar(tip - w, r * .84), polar(tip, r),
        polar(tip + w, r * .87), polar(a + step * .37, random(13, 21)));
    }
    const midpoint = (p, q) => [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2];
    const xy = p => p.map(n => n.toFixed(2)).join(' ');
    let d = 'M ' + xy(midpoint(points[points.length - 1], points[0]));
    points.forEach((p, j) => { d += ' Q ' + xy(p) + ' ' + xy(midpoint(p, points[(j + 1) % points.length])); });
    svg.appendChild(make('path', { d: d + ' Z', fill: 'currentColor' }));
    for (let j = 0; j < 9; j++) {
      const a = random(0, Math.PI * 2);
      const [x, y] = polar(a, random(36, 54));
      svg.appendChild(make('ellipse', {
        cx: x.toFixed(2), cy: y.toFixed(2), rx: random(1.1, 3.0).toFixed(2),
        ry: random(2.0, 5.2).toFixed(2), fill: 'currentColor',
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
