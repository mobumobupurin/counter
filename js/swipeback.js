// 画面の左端から右へスワイプして戻る（ホーム画面に追加したアプリ用。Safari のタブでは Safari 自身の戻るに任せる）
const EDGE = 28; // 左端からこの幅で触り始めたら対象

const isStandalone = () => window.navigator.standalone === true || window.matchMedia?.('(display-mode: standalone)').matches;
// 何か上に開いているときは使わない（シート・ビューア・ガチャ演出など）
const overlayOpen = () => !!document.querySelector('.sheet-root, .dialog-root, .viewer, .gacha-reveal, .complete-banner, .drag-ghost');

export function enableEdgeSwipeBack(app, canBack, doBack, { force = false } = {}) {
  let st = null; // {x, y, t, top, under, active}

  const screens = () => [...app.querySelectorAll(':scope > .screen:not(.leave)')];

  app.addEventListener(
    'touchstart',
    (e) => {
      if (!(force || isStandalone()) || e.touches.length !== 1) return;
      const t = e.touches[0];
      if (t.clientX > EDGE || !canBack() || overlayOpen()) return;
      const list = screens();
      if (list.length < 2) return;
      st = { x: t.clientX, y: t.clientY, t: performance.now(), top: list[list.length - 1], under: list[list.length - 2], active: false, dx: 0 };
    },
    { passive: true }
  );

  app.addEventListener(
    'touchmove',
    (e) => {
      if (!st) return;
      const t = e.touches[0];
      const dx = t.clientX - st.x;
      const dy = t.clientY - st.y;
      if (!st.active) {
        if (Math.abs(dy) > 10 && Math.abs(dy) > Math.abs(dx)) return (st = null); // 縦スクロール
        if (dx < 8) return;
        st.active = true;
        st.top.classList.add('swiping');
        st.under.classList.add('swiping-under');
      }
      e.preventDefault();
      st.dx = Math.max(0, dx);
      const w = window.innerWidth;
      st.top.style.transform = `translateX(${st.dx}px)`;
      st.under.style.transform = `translateX(${(-0.25 * (1 - st.dx / w) * 100).toFixed(2)}%)`;
      st.under.style.setProperty('--shade', (0.35 * (1 - st.dx / w)).toFixed(3));
    },
    { passive: false }
  );

  const end = () => {
    if (!st) return;
    const s = st;
    st = null;
    if (!s.active) return;
    const w = window.innerWidth;
    const v = s.dx / Math.max(1, performance.now() - s.t); // px/ms
    const go = s.dx > w * 0.33 || (v > 0.5 && s.dx > 40);
    const dur = 220;
    s.top.style.transition = `transform ${dur}ms cubic-bezier(.2,.8,.2,1)`;
    s.under.style.transition = `transform ${dur}ms cubic-bezier(.2,.8,.2,1)`;
    requestAnimationFrame(() => {
      s.top.style.transform = go ? `translateX(${w}px)` : 'translateX(0)';
      s.under.style.transform = go ? 'translateX(0)' : 'translateX(-25%)';
    });
    setTimeout(() => {
      s.under.classList.remove('swiping-under');
      s.under.style.transition = s.under.style.transform = '';
      s.under.style.removeProperty('--shade');
      if (go) {
        s.top.classList.add('swiped');
        doBack();
      } else {
        s.top.classList.remove('swiping');
        s.top.style.transition = s.top.style.transform = '';
      }
    }, dur + 20);
  };
  app.addEventListener('touchend', end);
  app.addEventListener('touchcancel', end);
}
