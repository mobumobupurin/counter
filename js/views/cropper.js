// 画像トリミング
//  ・枠の外も暗く表示して、画像全体を見ながら調整できる
//  ・枠の外をドラッグしても動かせる、ピンチ／スライダー／ホイールで拡大縮小
//  ・「全体を入れる」で画像全体を枠に収める（余白はぼかした画像で埋める）
//  ・ダブルタップで「枠いっぱい」に戻す
import { h, $, $$ } from '../util.js';
import { icon } from '../icons.js';
import { openSheet } from '../ui.js';

const MAX_ZOOM = 8; // 枠いっぱいの何倍まで拡大できるか

/** 比率の選択肢 */
export const ASPECTS = {
  square: { label: '1:1', value: 1 },
  original: { label: '元の比率', value: null },
  free: { label: '自由', value: null, free: true },
  // 縦
  tall: { label: '9:16', value: 9 / 16, dir: 'v' },
  portrait: { label: '3:4', value: 3 / 4, dir: 'v' },
  portrait23: { label: '2:3', value: 2 / 3, dir: 'v' },
  // 横
  wide: { label: '16:9', value: 16 / 9, dir: 'h' },
  landscape: { label: '4:3', value: 4 / 3, dir: 'h' },
  photo32: { label: '3:2', value: 3 / 2, dir: 'h' },
};
/** 詳細画像・ギャラリー用：元の比率と1:1、縦3種、横3種 */
export const ALL_ASPECTS = ['original', 'free', 'square', 'tall', 'portrait', 'portrait23', 'wide', 'landscape', 'photo32'];

/** 比率ボタン（形の小さな見本つき） */
function aspectBtn(k) {
  const a = ASPECTS[k];
  const v = a.value;
  // 見本の枠：長い辺を14pxに
  const w = v ? Math.round(v >= 1 ? 14 : 14 * v) : 12;
  const hgt = v ? Math.round(v >= 1 ? 14 / v : 14) : 12;
  const shape = a.free ? `<i class="ar-shape free-crop"></i>` : v ? `<i class="ar-shape" style="width:${w}px;height:${hgt}px"></i>` : '<i class="ar-shape free"></i>';
  return `<button type="button" class="chip-btn small" data-aspect="${k}">${shape}${a.label}</button>`;
}
function aspectsHTML(aspects) {
  if (aspects.length < 2) return '';
  const base = aspects.filter((k) => !ASPECTS[k].dir);
  const v = aspects.filter((k) => ASPECTS[k].dir === 'v');
  const hz = aspects.filter((k) => ASPECTS[k].dir === 'h');
  const row = (label, keys) => (keys.length ? `<div class="crop-aspects"><span class="field-label">${label}</span>${keys.map(aspectBtn).join('')}</div>` : '');
  return `<div class="crop-aspect-rows">${row('比率', base)}${row('縦', v)}${row('横', hz)}</div>`;
}

/**
 * トリミング画面を開く
 * @param {{source:Blob, aspects:string[], aspect?:string, crop?:{cx:number,cy:number,zoom:number}, maxSize:number, title?:string}} o
 * @returns {Promise<{blob:Blob, crop:object}|null>} キャンセル時は null
 */
export function openCropper(o) {
  return new Promise((resolve) => {
    const aspects = o.aspects;
    let aspectKey = aspects.includes(o.aspect) ? o.aspect : aspects[0];
    let done = false;

    const body = h(`
      <div class="cropper">
        <div class="crop-area" aria-label="トリミング。ドラッグで移動、ピンチで拡大縮小">
          <div class="crop-fill"><img alt="" draggable="false"></div>
          <img class="crop-img" alt="" draggable="false">
          <div class="crop-window"><div class="crop-grid"><i></i><i></i><i></i><i></i></div>
            ${['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w'].map((d) => `<b class="crop-handle h-${d}" data-h="${d}"></b>`).join('')}
          </div>
        </div>
        <div class="crop-zoom">
          <button type="button" class="icon-btn subtle" data-z="-1" aria-label="縮小">${icon('minus', 20)}</button>
          <input type="range" min="0" max="1000" value="0" aria-label="拡大率">
          <button type="button" class="icon-btn subtle" data-z="1" aria-label="拡大">${icon('plus', 20)}</button>
        </div>
        <div class="crop-quick">
          <button type="button" class="chip-btn small" data-fit="contain">${icon('fitIn', 16)}全体を入れる</button>
          <button type="button" class="chip-btn small" data-fit="cover">${icon('fitFill', 16)}枠いっぱい</button>
        </div>
        ${aspectsHTML(aspects)}
        ${o.note ? `<p class="crop-note">${o.note}</p>` : ''}
        <p class="hint center crop-hint-normal">ドラッグで位置、ピンチやスライダーで大きさを調整（ダブルタップで枠いっぱいに戻ります）</p>
        <p class="hint center crop-hint-free">枠の角や辺をドラッグして、好きな形に切り取れます</p>
      </div>`);

    const area = $('.crop-area', body);
    const win = $('.crop-window', body);
    const img = $('.crop-img', body);
    const fill = $('.crop-fill', body); // 「全体を入れる」ときの余白（保存時と同じぼかし）
    const slider = $('input[type=range]', body);
    const url = URL.createObjectURL(o.source);

    // nw,nh: 画像の元サイズ / AW,AH: 表示エリア / W,H: 切り取り枠 / ox,oy: 枠の左上（エリア基準）
    // s: 表示倍率 / tx,ty: 画像左上の位置（枠基準）
    let nw = 0, nh = 0, AW = 0, AH = 0, W = 0, H = 0, ox = 0, oy = 0;
    let s = 1, coverS = 1, containS = 1, tx = 0, ty = 0;

    // 「自由」のときの比率（枠の角や辺をドラッグして変える）
    let freeRatio = o.crop?.aspect === 'free' && o.crop.ratio ? o.crop.ratio : null;
    const isFree = () => !!ASPECTS[aspectKey].free;
    const aspectValue = () => (isFree() ? freeRatio || nw / nh : ASPECTS[aspectKey].value ?? nw / nh);

    function layout() {
      AW = area.clientWidth || 320;
      AH = Math.round(Math.min(window.innerHeight * 0.52, 560, Math.max(260, AW * 1.05)));
      area.style.height = AH + 'px';
      // 枠はエリアより一回り小さく（周りの画像が見えるように）
      const pad = Math.max(18, Math.min(AW, AH) * 0.07);
      const a = aspectValue();
      W = AW - pad * 2;
      H = W / a;
      if (H > AH - pad * 2) {
        H = AH - pad * 2;
        W = H * a;
      }
      W = Math.round(W);
      H = Math.round(H);
      ox = Math.round((AW - W) / 2);
      oy = Math.round((AH - H) / 2);
      for (const node of [win, fill]) Object.assign(node.style, { left: ox + 'px', top: oy + 'px', width: W + 'px', height: H + 'px' });
      coverS = Math.max(W / nw, H / nh); // 枠を覆う倍率
      containS = Math.min(W / nw, H / nh); // 全体が収まる倍率
    }

    function clampAxis(t, imgSize, winSize) {
      // 画像が枠より大きい → 枠に隙間ができないように / 小さい → 枠の中に収める
      return imgSize >= winSize ? Math.min(0, Math.max(winSize - imgSize, t)) : Math.max(0, Math.min(winSize - imgSize, t));
    }

    function apply() {
      s = Math.min(Math.max(s, containS), coverS * MAX_ZOOM);
      tx = clampAxis(tx, nw * s, W);
      ty = clampAxis(ty, nh * s, H);
      img.style.transform = `translate(${ox + tx}px, ${oy + ty}px) scale(${s})`;
      const lo = Math.log(containS);
      const hi = Math.log(coverS * MAX_ZOOM);
      slider.value = String(Math.round(((Math.log(s) - lo) / Math.max(1e-6, hi - lo)) * 1000));
      $$('[data-fit]', body).forEach((b) => {
        const target = b.dataset.fit === 'cover' ? coverS : containS;
        b.classList.toggle('active', Math.abs(s - target) / target < 0.01);
      });
    }

    /** エリア内の点 (px, py) を中心に倍率を変える */
    function zoomAt(newS, px = ox + W / 2, py = oy + H / 2) {
      newS = Math.min(Math.max(newS, containS), coverS * MAX_ZOOM);
      const ix = (px - ox - tx) / s;
      const iy = (py - oy - ty) / s;
      s = newS;
      tx = px - ox - ix * s;
      ty = py - oy - iy * s;
      apply();
    }

    function animateTo(fn) {
      img.classList.add('smooth');
      fn();
      setTimeout(() => img.classList.remove('smooth'), 220);
    }

    function setCentered(newS) {
      const c = currentCrop();
      s = newS;
      tx = W / 2 - c.cx * nw * s;
      ty = H / 2 - c.cy * nh * s;
      apply();
    }

    /** 中心位置と倍率（枠いっぱい基準）を保ったまま作り直す */
    function relayout(center, zoom) {
      layout();
      s = coverS * zoom;
      tx = W / 2 - center.cx * nw * s;
      ty = H / 2 - center.cy * nh * s;
      apply();
    }

    function currentCrop() {
      const c = { cx: (W / 2 - tx) / s / nw, cy: (H / 2 - ty) / s / nh, zoom: s / coverS, aspect: aspectKey };
      if (isFree()) c.ratio = W / H;
      return c;
    }

    function paintAspectButtons() {
      $$('[data-aspect]', body).forEach((b) => b.classList.toggle('active', b.dataset.aspect === aspectKey));
      body.classList.toggle('free-mode', isFree());
    }

    // ---------- 「自由」：枠の角や辺をドラッグして大きさ・形を変える ----------
    const MIN = 48;
    let resizing = null;
    win.addEventListener('pointerdown', (e) => {
      const hd = e.target.closest('[data-h]');
      if (!hd || !isFree()) return;
      e.stopPropagation();
      hd.setPointerCapture(e.pointerId);
      // 画像はエリア上で動かさない（枠だけ動く）
      resizing = { id: e.pointerId, d: hd.dataset.h, x: e.clientX, y: e.clientY, L: ox, T: oy, R: ox + W, B: oy + H, ix: ox + tx, iy: oy + ty };
      body.classList.add('resizing');
    });
    win.addEventListener('pointermove', (e) => {
      if (!resizing || e.pointerId !== resizing.id) return;
      const r = resizing;
      const dx = e.clientX - r.x;
      const dy = e.clientY - r.y;
      let { L, T, R, B } = r;
      // 画像からはみ出さないように（画像がエリアより小さいときはエリアまで）
      const imgL = Math.max(0, r.ix), imgT = Math.max(0, r.iy);
      const imgR = Math.min(AW, r.ix + nw * s), imgB = Math.min(AH, r.iy + nh * s);
      if (r.d.includes('w')) L = Math.min(Math.max(imgL, L + dx), R - MIN);
      if (r.d.includes('e')) R = Math.max(Math.min(imgR, R + dx), L + MIN);
      if (r.d.includes('n')) T = Math.min(Math.max(imgT, T + dy), B - MIN);
      if (r.d.includes('s')) B = Math.max(Math.min(imgB, B + dy), T + MIN);
      ox = Math.round(L);
      oy = Math.round(T);
      W = Math.round(R - L);
      H = Math.round(B - T);
      for (const node of [win, fill]) Object.assign(node.style, { left: ox + 'px', top: oy + 'px', width: W + 'px', height: H + 'px' });
      tx = r.ix - ox;
      ty = r.iy - oy;
      img.style.transform = `translate(${ox + tx}px, ${oy + ty}px) scale(${s})`;
    });
    const endResize = (e) => {
      if (!resizing || e.pointerId !== resizing.id) return;
      resizing = null;
      body.classList.remove('resizing');
      // 離したら、その形のまま枠を真ん中に大きく戻す（中身はそのまま拡大）
      freeRatio = W / H;
      coverS = Math.max(W / nw, H / nh);
      const c = currentCrop();
      animateTo(() => relayout(c, c.zoom));
    };
    win.addEventListener('pointerup', endResize);
    win.addEventListener('pointercancel', endResize);

    // ---------- 操作（エリア全体で受け付ける） ----------
    const pointers = new Map();
    let pinch = null;
    let lastTap = 0;

    area.addEventListener('pointerdown', (e) => {
      area.setPointerCapture(e.pointerId);
      pointers.set(e.pointerId, { x: e.clientX, y: e.clientY, sx: e.clientX, sy: e.clientY });
      if (pointers.size === 2) startPinch();
    });

    function startPinch() {
      const [a, b] = [...pointers.values()];
      const r = area.getBoundingClientRect();
      pinch = { dist: Math.hypot(a.x - b.x, a.y - b.y), s, mx: (a.x + b.x) / 2 - r.left, my: (a.y + b.y) / 2 - r.top };
    }

    area.addEventListener('pointermove', (e) => {
      const prev = pointers.get(e.pointerId);
      if (!prev) return;
      const cur = { ...prev, x: e.clientX, y: e.clientY };
      pointers.set(e.pointerId, cur);
      if (pointers.size >= 2 && pinch) {
        const [a, b] = [...pointers.values()];
        const r = area.getBoundingClientRect();
        const mx = (a.x + b.x) / 2 - r.left;
        const my = (a.y + b.y) / 2 - r.top;
        tx += mx - pinch.mx;
        ty += my - pinch.my;
        pinch.mx = mx;
        pinch.my = my;
        zoomAt(pinch.s * (Math.hypot(a.x - b.x, a.y - b.y) / pinch.dist), mx, my);
      } else if (pointers.size === 1) {
        tx += cur.x - prev.x;
        ty += cur.y - prev.y;
        apply();
      }
    });

    const endPointer = (e) => {
      const p = pointers.get(e.pointerId);
      pointers.delete(e.pointerId);
      if (pointers.size < 2) pinch = null;
      if (pointers.size === 2) startPinch();
      // ダブルタップ判定（ほとんど動かさずに2回タップ）
      if (p && e.type === 'pointerup' && pointers.size === 0 && Math.hypot(p.x - p.sx, p.y - p.sy) < 8) {
        const now = Date.now();
        if (now - lastTap < 320) {
          animateTo(() => setCentered(coverS));
          lastTap = 0;
        } else lastTap = now;
      }
    };
    area.addEventListener('pointerup', endPointer);
    area.addEventListener('pointercancel', endPointer);

    // iOS Safari のピンチでページ自体が拡大されるのを防ぐ
    const stopGesture = (e) => e.preventDefault();
    area.addEventListener('gesturestart', stopGesture);
    area.addEventListener('gesturechange', stopGesture);
    area.addEventListener('dblclick', (e) => e.preventDefault());

    area.addEventListener(
      'wheel',
      (e) => {
        e.preventDefault();
        const r = area.getBoundingClientRect();
        zoomAt(s * Math.exp(-e.deltaY * 0.002), e.clientX - r.left, e.clientY - r.top);
      },
      { passive: false }
    );

    slider.addEventListener('input', () => {
      const lo = Math.log(containS);
      const hi = Math.log(coverS * MAX_ZOOM);
      zoomAt(Math.exp(lo + (hi - lo) * (Number(slider.value) / 1000)));
    });

    body.addEventListener('click', (e) => {
      const z = e.target.closest('[data-z]');
      if (z) animateTo(() => zoomAt(s * (z.dataset.z === '1' ? 1.25 : 0.8)));
      const f = e.target.closest('[data-fit]');
      if (f) animateTo(() => setCentered(f.dataset.fit === 'cover' ? coverS : containS));
      const a = e.target.closest('[data-aspect]');
      if (a) {
        const c = currentCrop();
        if (ASPECTS[a.dataset.aspect].free && !isFree()) freeRatio = W / H; // 今の形から始める
        aspectKey = a.dataset.aspect;
        paintAspectButtons();
        animateTo(() => relayout(c, Math.max(c.zoom, 0)));
      }
    });

    const onResize = () => {
      if (!nw) return;
      const c = currentCrop();
      relayout(c, c.zoom);
    };
    window.addEventListener('resize', onResize);

    // ---------- 書き出し ----------
    async function render() {
      // 出力は「枠」の中身。画像が枠より小さい部分は、ぼかした画像で埋める
      // 出力の長辺 = 枠が元画像で何pxぶんに当たるか（上限 maxSize）。元画像以上には拡大しない
      const outLong = Math.min(o.maxSize, Math.max(W, H) / s);
      const cw = Math.max(1, Math.round(W >= H ? outLong : (outLong * W) / H));
      const ch = Math.max(1, Math.round((cw * H) / W));
      const f = cw / W;
      const canvas = document.createElement('canvas');
      canvas.width = cw;
      canvas.height = ch;
      const ctx = canvas.getContext('2d');
      ctx.imageSmoothingQuality = 'high';
      const dw = nw * s * f;
      const dh = nh * s * f;
      if (dw < cw - 0.5 || dh < ch - 0.5) {
        // 小さく縮めてから引き伸ばすと、どの環境でもぼかしになる
        const tiny = document.createElement('canvas');
        tiny.width = 24;
        tiny.height = Math.max(1, Math.round(24 * (ch / cw)));
        const tc = tiny.getContext('2d');
        const cs = Math.max(tiny.width / nw, tiny.height / nh);
        tc.drawImage(img, (tiny.width - nw * cs) / 2, (tiny.height - nh * cs) / 2, nw * cs, nh * cs);
        ctx.drawImage(tiny, 0, 0, cw, ch);
        ctx.fillStyle = 'rgba(0,0,0,0.18)';
        ctx.fillRect(0, 0, cw, ch);
      }
      ctx.drawImage(img, tx * f, ty * f, dw, dh);
      return new Promise((r) => canvas.toBlob((b) => r(b), 'image/jpeg', 0.88));
    }

    const sheet = openSheet({
      title: o.title || 'トリミング',
      body,
      left: 'キャンセル',
      right: '完了',
      wide: true,
      onRight: async (sh) => {
        const blob = await render();
        done = true;
        sh.close();
        resolve({ blob, crop: currentCrop() });
      },
      onClose: () => {
        window.removeEventListener('resize', onResize);
        URL.revokeObjectURL(url);
        if (!done) resolve(null);
      },
    });

    img.onload = () => {
      nw = img.naturalWidth;
      nh = img.naturalHeight;
      img.style.width = nw + 'px';
      img.style.height = nh + 'px';
      paintAspectButtons();
      requestAnimationFrame(() => {
        const c = o.crop || { cx: 0.5, cy: 0.5, zoom: 1 };
        relayout(c, c.zoom || 1);
        area.classList.add('ready');
      });
    };
    img.onerror = () => sheet.close();
    img.src = url;
    $('img', fill).src = url;
  });
}
