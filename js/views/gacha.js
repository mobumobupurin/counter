// ガチャ画面：登録した画像をレア度つきで引く。当たったものからそのままカウントできる
import { back } from '../nav.js';
import * as S from '../store.js';
import { h, esc, $, $$, fmtCount } from '../util.js';
import { icon } from '../icons.js';
import { openSheet, toast, pressAnim, popAnim } from '../ui.js';
import { click, haptic, fanfare } from '../feedback.js';
import { tierBadge } from './gachaSetup.js';
import { tabBarHTML, bindTabBar } from './tabs.js';

// 画面を離れても保持
const keep = { tags: new Set(), tagMode: 'any' };

const rand = (n) => Math.floor(Math.random() * n);
/** レア度の高さ（0 = 一番下） */
const levelOf = (tierId) => {
  const ids = S.tiers().map((t) => t.id);
  return ids.length - 1 - ids.indexOf(tierId);
};

/** カード（裏と表）。r = {c, img, tier, isNew?} */
export function cardHTML(r, extra = '') {
  return `<div class="g-card t-${esc(r.tier)} ${extra}">
    <div class="g-card-inner">
      <div class="g-face g-back"><span>${icon('star', 34)}</span></div>
      <div class="g-face g-front">
        <img class="g-bg" alt="" aria-hidden="true"><img class="g-img" alt="">
        <div class="g-shine"></div>
        <div class="g-badge">${tierBadge(r.tier)}</div>
        ${r.isNew ? '<div class="g-new">NEW!</div>' : ''}
        <div class="g-name">${esc(r.c.name)}</div>
      </div>
    </div>
  </div>`;
}
export async function fillCard(node, r) {
  const url = await S.imageURL(r.img);
  for (const im of $$('.g-bg, .g-img', node)) im.src = url || '';
}

/** コンプした瞬間の演出 */
export function completeBanner(container, completed, allComplete) {
  if (!completed.length && !allComplete) return;
  const names = completed.map((c) => `<li>${esc(c.name)}</li>`).join('');
  const b = h(`<div class="complete-banner">
    <div class="cb-inner">
      <p class="cb-title">${allComplete ? 'ALL COMPLETE!' : 'COMPLETE!'}</p>
      ${allComplete ? '<p class="cb-sub">すべてのカードを集めました！</p>' : ''}
      ${names ? `<ul class="cb-list">${names}</ul>` : ''}
      <p class="cb-sub small">タップで閉じる</p>
    </div>
  </div>`);
  container.appendChild(b);
  fanfare(4);
  haptic('strong');
  b.addEventListener('click', (e) => {
    e.stopPropagation();
    b.classList.add('hide');
    setTimeout(() => b.remove(), 250);
  });
}

export function renderGacha(root, nav) {
  root.innerHTML = '';
  const el = h(`
    <div class="gacha-page">
      <div class="gacha-rays" aria-hidden="true"></div>
      <header class="random-top gacha-top">
        <button class="back-btn glass-pill" data-act="back">${icon('back', 22)}<span>ホーム</span></button>
        <div class="nav-spacer"></div>
        <button class="chip-btn glass" data-act="tag"></button>
        <button class="icon-btn glass" data-act="setup" aria-label="ガチャ設定">${icon('gear', 20)}</button>
      </header>
      <main class="gacha-main">
        <button class="gacha-hero" data-act="pull1" aria-label="パックを開ける（1回引く）">
          <span class="hero-glow"></span>
          <span class="pack">
            <span class="pk-body"><span class="pk-foil"></span><span class="pk-logo">${icon('star', 40)}</span><span class="pk-name">${esc(S.settings().appName || 'カウンター')}</span></span>
            <span class="pk-top"><span class="pk-foil"></span></span>
          </span>
        </button>
        <p class="gacha-pool"></p>
        <div class="gacha-links">
          <button class="book-entry" data-act="book">
            <span class="be-label">${icon('grid', 18)}図鑑</span>
            <span class="be-bar"><i></i></span>
            <span class="be-num"></span>
          </button>
        </div>
        <button class="gacha-rates" data-act="rates"></button>
        <div class="gacha-buttons">
          <button class="gacha-btn" data-act="pull1"><b>1回</b><span>引く</span></button>
          <button class="gacha-btn ten" data-act="pull10"><b>10連</b><span>ガチャ</span></button>
        </div>
      </main>
      <div class="random-empty" hidden></div>
      ${tabBarHTML('gacha')}
    </div>`);
  root.appendChild(el);
  bindTabBar(el);

  const pool = () => S.gachaPool(keep.tags, keep.tagMode);

  function paint() {
    const list = [...keep.tags];
    const label = !list.length ? 'すべて' : list.length === 1 ? list[0] : `${list[0]} ほか${list.length - 1}`;
    $('[data-act="tag"]', el).innerHTML = `${icon('tag', 16)}<span>${esc(label)}</span>${icon('chevD', 14)}`;
    const p = pool();
    const empty = $('.random-empty', el);
    el.classList.toggle('is-empty', !p.length);
    empty.hidden = !!p.length;
    if (!p.length) {
      empty.innerHTML = `<div class="empty">
        <div class="empty-icon">${icon('star', 40)}</div>
        <p class="empty-title">${keep.tags.size ? '選んだタグには引ける画像がありません' : 'ガチャに出る画像がありません'}</p>
        <p>カウンターに画像を登録すると、ガチャで引けるようになります。<br>右上の⚙からレア度を決められます。</p>
        ${keep.tags.size ? '<button class="primary-btn" data-act="all">すべてから引く</button>' : ''}
      </div>`;
      return;
    }
    const eff = S.effectiveRates(p);
    $('.gacha-pool', el).textContent = `対象 ${p.length}枚`;
    const comp = S.completionAll(keep.tags, keep.tagMode);
    const pct = comp.total ? Math.floor((comp.owned / comp.total) * 100) : 0;
    $('.be-num', el).textContent = `${comp.owned} / ${comp.total}（${pct}%）`;
    $('.be-bar i', el).style.width = pct + '%';
    $('.book-entry', el).classList.toggle('complete', comp.complete);
    $('.gacha-rates', el).innerHTML = S.tiers()
      .filter((t) => eff[t.id] > 0)
      .map((t) => `<span>${tierBadge(t.id, t.name, 'mini')}<em>${eff[t.id] < 10 ? eff[t.id].toFixed(1) : Math.round(eff[t.id])}%</em></span>`)
      .join('');
  }

  // ---------- 引く ----------
  async function doPull(n) {
    const p = pool();
    if (!p.length) return;
    // 同じカードが複数回出ても別々に扱えるよう、1枚ずつコピーする
    const res = S.pull(n, p).map((r) => ({ ...r }));
    haptic();
    click('tap');
    // 入手済みにして、NEW とコンプを判定
    const { isNew, completed, allComplete } = await S.markOwned(res);
    res.forEach((r, i) => (r.isNew = isNew[i]));
    const done = { completed, allComplete };
    if (n === 1) showSingle(res[0], { animate: true, done });
    else showTen(res, done);
  }

  // ---------- 演出の部品 ----------
  function particles(n, cls = '') {
    let s = '';
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2;
      const d = 120 + Math.random() * 260;
      s += `<i class="pt ${cls}" style="--dx:${Math.cos(a) * d}px;--dy:${Math.sin(a) * d}px;--d:${0.5 + Math.random() * 0.7}s;--s:${0.5 + Math.random()}"></i>`;
    }
    return `<div class="particles">${s}</div>`;
  }

  /** 紙吹雪（上から降ってくる） */
  function confetti(container, n = 60) {
    const colors = ['#ff4f9a', '#ffd23f', '#5ec8ff', '#9b6bff', '#4fe0a8', '#ff8a3d'];
    let s = '';
    for (let i = 0; i < n; i++) {
      s += `<i style="left:${Math.random() * 100}%;--c:${colors[rand(colors.length)]};--dl:${(Math.random() * 0.9).toFixed(2)}s;--du:${(2.2 + Math.random() * 1.8).toFixed(2)}s;--rx:${rand(720) - 360}deg;--sx:${(Math.random() * 80 - 40).toFixed(0)}px;--w:${5 + rand(5)}px"></i>`;
    }
    const box = h(`<div class="confetti" aria-hidden="true">${s}</div>`);
    container.appendChild(box);
    setTimeout(() => box.remove(), 5200);
  }

  /** 白いパック（n枚入り） */
  function packHTML(n) {
    const name = esc(S.settings().appName || 'カウンター');
    return `<div class="pack-wrap">
      <div class="pk-halo"></div>
      <div class="pk-rays"></div>
      <div class="pk-ring"></div>
      <div class="pack">
        <div class="pk-body">
          <div class="pk-foil"></div>
          <div class="pk-logo">${icon('star', 40)}</div>
          <div class="pk-name">${name}</div>
          ${n > 1 ? `<div class="pk-count">×${n}</div>` : ''}
        </div>
        <div class="pk-top"><div class="pk-foil"></div></div>
      </div>
    </div>
    <div class="rv-tiername"></div>`;
  }

  // 段階ごとの光の色：レア度バッジの色と同じにする（css の .t-R などの --step-c）
  const stepColor = (() => {
    const cache = {};
    return (id) => {
      if (!cache[id]) {
        const probe = document.createElement('i');
        probe.className = `t-${id}`;
        probe.hidden = true;
        document.body.appendChild(probe);
        cache[id] = getComputedStyle(probe).getPropertyValue('--step-c').trim() || '#fff';
        probe.remove();
      }
      return cache[id];
    };
  })();

  /**
   * パックの「ため」。タップするたびに光が R → SR → … と1段ずつ上がる。
   * もう上がらないところでタップすると破れる（UR以上は震えてから）。
   * 破ったあと、UR以上はレア度の名前を大きく出してから then()。
   * 戻り値 tap() をタップのたびに呼ぶ
   */
  function setupPack(ov, target, timers, then) {
    const ladder = S.tiers().map((t) => t.id).reverse().slice(0, target + 1);
    const ring = $('.pk-ring', ov);
    const wrap = $('.pack-wrap', ov);
    let step = -1;
    let busy = true;
    let torn = false;
    const apply = () => {
      const id = ladder[step];
      ov.style.setProperty('--pk-c', stepColor(id));
      ov.dataset.step = id;
      ov.classList.add('glowing');
      ov.classList.toggle('pk-rainbow', id === 'LR');
      ring.classList.remove('pulse');
      void ring.offsetWidth;
      ring.classList.add('pulse');
    };
    const bump = () => {
      wrap.classList.remove('bump');
      void wrap.offsetWidth;
      wrap.classList.add('bump');
    };
    // パックが落ちてきたら、まず白く光って「タップ待ち」
    timers.push(
      setTimeout(() => {
        step = 0;
        apply();
        busy = false;
        ov.classList.add('pk-ready');
      }, 520)
    );
    const tear = () => {
      torn = true;
      ov.classList.remove('pack-shake', 'pk-ready', 'pk-charging');
      ov.classList.add('torn');
      click('tap');
      haptic(target >= 2 ? 'strong' : 'light');
      if (target >= 3) {
        timers.push(
          setTimeout(() => {
            const tid = ladder[ladder.length - 1];
            const tn = $('.rv-tiername', ov);
            tn.textContent = S.tierName(tid);
            tn.className = `rv-tiername t-${tid}`;
            ov.classList.add('tiering');
            fanfare(2);
            haptic('strong');
          }, 480)
        );
        timers.push(setTimeout(then, 480 + 1150));
      } else timers.push(setTimeout(then, 520));
    };
    // 1回タップしたら、あとは自動で 段階的に光が上がる → ためる → ドン！
    let started = false;
    return function tap() {
      if (busy || torn || started) return;
      started = true;
      ov.classList.remove('pk-ready');
      ov.classList.add('pk-charging');
      bump();
      click('tap');
      haptic('light');
      let t = 380;
      for (let i = 1; i < ladder.length; i++) {
        timers.push(
          setTimeout(() => {
            step = i;
            apply();
            bump();
            click('up');
            haptic(i >= 3 ? 'strong' : 'light');
          }, t)
        );
        t += Math.max(330, 520 - i * 50); // だんだん速く
      }
      // ため：震えながら光が強くなる（レアほど長く・激しく）
      const holdMs = [450, 550, 700, 900, 1100][target] ?? 600;
      timers.push(
        setTimeout(() => {
          ov.classList.add('pack-shake', `hold-${Math.min(target, 4)}`);
          haptic(target >= 2 ? 'strong' : 'light');
        }, t)
      );
      timers.push(setTimeout(tear, t + holdMs));
    };
  }

  /** 演出のフェーズを片付ける */
  const clearPhases = (ov) => ov.classList.remove('phase-pack', 'pk-ready', 'pk-charging', 'hold-0', 'hold-1', 'hold-2', 'hold-3', 'hold-4', 'glowing', 'pk-rainbow', 'pack-shake', 'torn', 'tiering');

  // ---------- 1回：パックが光って開く → カード ----------
  function showSingle(r, { animate = false, onTop = false, done = null } = {}) {
    const lv = levelOf(r.tier);
    const ov = h(`
      <div class="gacha-reveal single t-${esc(r.tier)} lv-${lv} ${animate ? 'phase-pack' : 'revealed'} ${onTop ? 'on-top' : ''}">
        <div class="rv-bg"></div>
        <div class="rv-light"></div>
        <div class="rv-rays"></div>
        ${particles(lv >= 2 ? 40 : 18)}
        ${animate ? packHTML(1) : ''}
        <div class="rv-flash"></div>
        <div class="rv-stage">${cardHTML(r)}</div>
        <div class="rv-info">
          <div class="rv-actions">
            <button class="rv-btn like" data-r="like"><span class="heart">${icon('heart', 26)}</span><span>カウント</span><b class="rv-total"></b></button>
            <button class="rv-btn again" data-r="again">${icon('shuffle', 22)}<span>${onTop ? '閉じる' : 'もう1回'}</span></button>
            <button class="rv-btn" data-r="detail">${icon('chevR', 22)}<span>詳細へ</span></button>
          </div>
        </div>
        ${animate ? '<p class="rv-tap">パックをタップ！</p><button class="rv-skipbtn" data-r="skip">スキップ ' + icon('chevR', 14) + '</button>' : ''}
        <button class="rv-close icon-btn glass" data-r="close" aria-label="閉じる">${icon('x', 20)}</button>
      </div>`);
    el.appendChild(ov);
    fillCard(ov, r);
    const paintTotal = () => {
      $('.rv-total', ov).textContent = `累計 ${fmtCount(S.total(r.c.id))}`;
    };
    paintTotal();

    const timers = [];
    const reveal = () => {
      if (ov.classList.contains('revealed')) return;
      timers.forEach(clearTimeout);
      clearPhases(ov);
      ov.classList.add('revealed');
      fanfare(lv);
      haptic('strong');
      if (lv >= 2) confetti(ov, lv >= 3 ? 90 : 55);
      if (done) setTimeout(() => completeBanner(ov, done.completed, done.allComplete), 900);
    };
    const tapPack = animate ? setupPack(ov, lv, timers, reveal) : null;

    ov.addEventListener('click', async (e) => {
      const b = e.target.closest('[data-r]');
      if (!ov.classList.contains('revealed')) {
        if (b?.dataset.r === 'skip' || ov.classList.contains('tiering')) return reveal();
        if (ov.classList.contains('phase-pack') && !ov.classList.contains('torn')) tapPack();
        return;
      }
      if (!b) return;
      switch (b.dataset.r) {
        case 'like':
          click('up');
          haptic();
          pressAnim($('.heart', b));
          S.increment(r.c.id).catch(() => toast('保存に失敗しました'));
          paintTotal();
          popAnim($('.rv-total', ov));
          b.classList.add('liked');
          break;
        case 'again':
          close();
          if (!onTop) setTimeout(() => doPull(1), 120);
          break;
        case 'detail':
          close();
          closeAll();
          nav(`#/detail/${encodeURIComponent(r.c.id)}`);
          break;
        case 'close':
          close();
          break;
      }
    });
    function close() {
      timers.forEach(clearTimeout);
      ov.classList.add('closing');
      setTimeout(() => ov.remove(), 220);
    }
  }

  // ---------- 10連：パックが光って開く → 10枚の裏面が順番にめくれる ----------
  function showTen(res, done = null) {
    const best = Math.max(...res.map((r) => levelOf(r.tier)));
    const bestTier = res.find((r) => levelOf(r.tier) === best).tier;
    const newCount = res.filter((r) => r.isNew).length;
    const ov = h(`
      <div class="gacha-reveal ten lv-${best} phase-pack t-${esc(bestTier)}">
        <div class="rv-bg"></div>
        <div class="rv-light"></div>
        <div class="rv-rays"></div>
        ${packHTML(res.length)}
        <div class="rv-flash"></div>
        <p class="rv-tap">パックをタップ！</p>
        <button class="rv-skipbtn" data-r="skip">スキップ ${icon('chevR', 14)}</button>
        <div class="ten-head">
          <p class="th-best">${tierBadge(bestTier)}<span>が出た！</span></p>
          <p class="th-new">${newCount ? `<b>NEW</b> ${newCount}枚` : 'NEWはなし'}</p>
        </div>
        <div class="ten-grid">
          ${res.map((r, i) => `<button class="ten-slot lv-${levelOf(r.tier)}" data-i="${i}" style="--i:${i}">${cardHTML(r, 'small face-down')}</button>`).join('')}
        </div>
        <div class="rv-info">
          <div class="rv-actions">
            <button class="rv-btn again" data-r="again">${icon('shuffle', 22)}<span>もう10連</span></button>
            <button class="rv-btn" data-r="close">${icon('x', 22)}<span>閉じる</span></button>
          </div>
          <p class="rv-skip"><span class="sk-wait">タップですぐに全部めくれます</span><span class="sk-done">カードを押すと大きく表示</span></p>
        </div>
      </div>`);
    el.appendChild(ov);
    $$('.ten-slot', ov).forEach((s, i) => fillCard(s, res[i]));

    const timers = [];
    const slots = $$('.ten-slot', ov);
    const flipped = new Set();

    const flip = (i, quiet = false) => {
      if (flipped.has(i)) return;
      flipped.add(i);
      const s = slots[i];
      s.classList.remove('tease');
      $('.g-card', s).classList.remove('face-down');
      s.classList.add('flipped');
      const lv = levelOf(res[i].tier);
      if (quiet) return;
      if (lv >= 2) {
        s.insertAdjacentHTML('beforeend', particles(lv >= 3 ? 26 : 14, 'small'));
        fanfare(Math.min(lv, 3));
        haptic('strong');
      } else click('tap');
    };
    const finish = () => {
      if (ov.classList.contains('done')) return;
      timers.forEach(clearTimeout);
      ov.classList.remove('st-grid');
      ov.classList.add('done');
      if (best >= 2) confetti(ov, best >= 3 ? 90 : 50);
      if (done) setTimeout(() => completeBanner(ov, done.completed, done.allComplete), 700);
    };
    const flipAll = () => {
      timers.forEach(clearTimeout);
      slots.forEach((_, i) => flip(i, true));
      fanfare(best);
      haptic('strong');
      setTimeout(finish, 450);
    };
    const startGrid = () => {
      if (ov.classList.contains('st-grid') || ov.classList.contains('done')) return;
      timers.forEach(clearTimeout);
      timers.length = 0;
      clearPhases(ov);
      ov.classList.add('st-grid');
      // 1枚ずつ順番にめくる。レアは裏のまま光って「溜め」てからめくる
      let t = 650;
      res.forEach((r, i) => {
        const lv = levelOf(r.tier);
        if (lv >= 2) {
          timers.push(setTimeout(() => slots[i].classList.add('tease'), t));
          t += 520;
        }
        timers.push(setTimeout(() => flip(i), t));
        t += 240;
      });
      timers.push(setTimeout(finish, t + 350));
    };
    const tapPack = setupPack(ov, best, timers, startGrid);

    ov.addEventListener('click', (e) => {
      const sk = e.target.closest('[data-r="skip"]');
      if (ov.classList.contains('phase-pack') || ov.classList.contains('tiering')) {
        if (sk || ov.classList.contains('tiering')) return startGrid();
        if (!ov.classList.contains('torn')) tapPack();
        return;
      }
      if (ov.classList.contains('st-grid')) return flipAll();
      const b = e.target.closest('[data-r]');
      if (b) {
        if (b.dataset.r === 'again') {
          close();
          setTimeout(() => doPull(10), 120);
        } else close();
        return;
      }
      const slot = e.target.closest('.ten-slot');
      if (slot) showSingle(res[Number(slot.dataset.i)], { onTop: true });
    });
    function close() {
      timers.forEach(clearTimeout);
      ov.classList.add('closing');
      setTimeout(() => ov.remove(), 220);
    }
  }

  function closeAll() {
    for (const o of $$('.gacha-reveal', el)) o.remove();
  }

  // ---------- タグ ----------
  function openTagPicker() {
    const tags = S.allTags();
    const sel = new Set([...keep.tags].filter((t) => tags.includes(t)));
    let mode = keep.tagMode;
    const body = h('<div class="tag-picker"></div>');
    const draw = () => {
      body.innerHTML = `
        <p class="hint">複数選べます。何も選ばなければすべてが対象です。</p>
        <div class="tag-grid">
          ${tags.map((t) => `<button class="tag-chip big ${sel.has(t) ? 'on' : ''}" data-t="${esc(t)}">${sel.has(t) ? icon('check', 15) : ''}${esc(t)}</button>`).join('') || '<p class="muted">タグはまだありません</p>'}
        </div>
        ${sel.size >= 2 ? `<div class="segmented small-seg"><button data-m="any" aria-selected="${mode === 'any'}">どれかを含む</button><button data-m="all" aria-selected="${mode === 'all'}">すべて含む</button></div>` : ''}
        ${sel.size ? '<button class="text-btn" data-clear>選択をクリア</button>' : ''}`;
    };
    draw();
    body.addEventListener('click', (e) => {
      const t = e.target.closest('[data-t]');
      if (t) sel.has(t.dataset.t) ? sel.delete(t.dataset.t) : sel.add(t.dataset.t);
      const m = e.target.closest('[data-m]');
      if (m) mode = m.dataset.m;
      if (e.target.closest('[data-clear]')) sel.clear();
      if (t || m || e.target.closest('[data-clear]')) draw();
    });
    openSheet({
      title: 'ガチャの対象',
      body,
      right: '完了',
      onRight: (sheet) => {
        keep.tags = sel;
        keep.tagMode = mode;
        sheet.close();
        paint();
      },
    });
  }

  el.addEventListener('click', (e) => {
    if (e.target.closest('.gacha-reveal')) return;
    const b = e.target.closest('[data-act]');
    if (!b) return;
    switch (b.dataset.act) {
      case 'back':
        back();
        break;
      case 'setup':
        nav('#/gacha-setup');
        break;
      case 'book':
        location.replace('#/gacha-book');
        break;
      case 'tag':
        openTagPicker();
        break;
      case 'all':
        keep.tags = new Set();
        paint();
        break;
      case 'rates':
      case 'setup2':
        nav('#/gacha-setup');
        break;
      case 'pull1':
        pressAnim(b);
        doPull(1);
        break;
      case 'pull10':
        pressAnim(b);
        doPull(10);
        break;
    }
  });

  const unsub = S.subscribe((ev) => {
    if (ev.type === 'counters' || ev.type === 'gacha' || (ev.type === 'settings' && (ev.key === 'gachaTiers' || ev.key === 'gachaOwned'))) paint();
  });
  paint();
  return {
    onShow: paint,
    destroy() {
      unsub();
      closeAll();
    },
  };
}
