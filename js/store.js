// アプリ状態（メモリ上のキャッシュ）と、変更・集計の窓口
import * as db from './db.js';
import { uid, dayKey, todayKey, parseDayKey, addDays } from './util.js';

const DATA_VERSION = 1;

export const DEFAULT_SETTINGS = {
  appName: 'カウンター',
  weekStart: 1, // 0=日曜, 1=月曜
  favCountMode: 'total', // 好きな順モードのカードに出す回数: 'total'=累計, 'day'=選択日
  sound: true,
  haptics: true,
  theme: 'system', // 'system' | 'light' | 'dark'（スタンダードのときの明るさ）
  skin: 'night', // 'night' = 大人っぽい（ピンク×ワイン） / 'standard' = 元の青紫
  randomFill: false, // ランダム画面で画像を画面いっぱいに表示するか
  // ガチャのレア度（上ほどレア）。id は固定、name と rate（%）はユーザーが変更できる
  gachaOwned: {}, // ガチャで入手したカード（画像ID → 入手回数）
  gachaHistory: [], // 引いた履歴（新しい順、最大 HISTORY_MAX 件）
  gachaTiers: [
    { id: 'LR', name: 'LR', rate: 1 },
    { id: 'UR', name: 'UR', rate: 3 },
    { id: 'SSR', name: 'SSR', rate: 10 },
    { id: 'SR', name: 'SR', rate: 26 },
    { id: 'R', name: 'R', rate: 60 },
  ],
};

const state = {
  counters: [], // 正規化済みカウンター
  byId: new Map(),
  // counterId -> Map(day -> [{id, ts}])
  recs: new Map(),
  // 集計キャッシュ
  totals: new Map(), // cid -> n
  yearTotals: new Map(), // cid -> Map(year -> n)
  monthTotals: new Map(), // cid -> Map('YYYY-MM' -> n)
  dayTotalsAll: new Map(), // day -> n（全カウンター合計）
  settings: { ...DEFAULT_SETTINGS },
  selectedDay: todayKey(),
  imageURLs: new Map(),
};

const listeners = new Set();
export function subscribe(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}
function emit(detail) {
  for (const fn of listeners) {
    try {
      fn(detail);
    } catch (e) {
      console.error(e);
    }
  }
}

// ---------- 正規化（古いデータ・欠けたフィールドに初期値を補う） ----------
function normalizeCounter(c, i) {
  return {
    id: c.id ?? uid(),
    name: typeof c.name === 'string' ? c.name : '名称未設定',
    iconImageId: c.iconImageId ?? null,
    detailImageId: c.detailImageId ?? null,
    createdAt: typeof c.createdAt === 'number' ? c.createdAt : Date.now(),
    order: typeof c.order === 'number' ? c.order : i,
    tags: Array.isArray(c.tags) ? c.tags.filter((t) => typeof t === 'string' && t.trim()) : [],
    infoFields: Array.isArray(c.infoFields)
      ? c.infoFields.map((f) => ({
          id: f.id ?? uid(),
          title: String(f.title ?? ''),
          content: String(f.content ?? ''),
        }))
      : [],
    pinned: !!c.pinned,
    // ギャラリー（ランダム表示用の関連画像）。古いデータには無いので空配列で補う
    gallery: Array.isArray(c.gallery) ? c.gallery.filter((x) => typeof x === 'string') : [],
    // ガチャのレア度（画像ID → ティアID / 'off' = ガチャに出さない）。未設定は一番下のティア
    rarity: c.rarity && typeof c.rarity === 'object' ? { ...c.rarity } : {},
    v: DATA_VERSION,
  };
}

function bump(map, key, n) {
  const v = (map.get(key) || 0) + n;
  if (v <= 0) map.delete(key);
  else map.set(key, v);
}

function indexRecord(r, sign) {
  const cid = r.counterId;
  if (!state.recs.has(cid)) state.recs.set(cid, new Map());
  const days = state.recs.get(cid);
  if (sign > 0) {
    if (!days.has(r.day)) days.set(r.day, []);
    days.get(r.day).push({ id: r.id, ts: r.ts });
  }
  state.totals.set(cid, (state.totals.get(cid) || 0) + sign);
  if (!state.yearTotals.has(cid)) state.yearTotals.set(cid, new Map());
  if (!state.monthTotals.has(cid)) state.monthTotals.set(cid, new Map());
  bump(state.yearTotals.get(cid), Number(r.day.slice(0, 4)), sign);
  bump(state.monthTotals.get(cid), r.day.slice(0, 7), sign);
  bump(state.dayTotalsAll, r.day, sign);
}

// ---------- 初期読み込み ----------
export async function load() {
  const [counters, records, settings] = await Promise.all([
    db.getAll('counters'),
    db.getAll('records'),
    db.getAll('settings'),
  ]);
  counters.sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
  state.counters = counters.map(normalizeCounter);
  state.byId = new Map(state.counters.map((c) => [c.id, c]));
  for (const r of records) {
    if (!state.byId.has(r.counterId) || typeof r.day !== 'string') continue;
    indexRecord(r, +1);
  }
  for (const days of state.recs.values()) {
    for (const arr of days.values()) arr.sort((a, b) => a.ts - b.ts);
  }
  const s = { ...DEFAULT_SETTINGS };
  for (const row of settings) if (row.key in DEFAULT_SETTINGS) s[row.key] = row.value;
  s.gachaTiers = normalizeTiers(s.gachaTiers);
  s.gachaOwned = s.gachaOwned && typeof s.gachaOwned === 'object' && !Array.isArray(s.gachaOwned) ? { ...s.gachaOwned } : {};
  s.gachaHistory = Array.isArray(s.gachaHistory) ? s.gachaHistory.filter((x) => x && x.img && x.cid) : [];
  state.settings = s;
}

// ---------- 参照 ----------
export const getState = () => state;
export const counters = () => state.counters;
export const counter = (id) => state.byId.get(id);
export const settings = () => state.settings;
export const selectedDay = () => state.selectedDay;

export function setSelectedDay(key) {
  state.selectedDay = key;
  emit({ type: 'selectedDay' });
}

export function allTags() {
  const set = new Set();
  for (const c of state.counters) for (const t of c.tags) set.add(t);
  return [...set].sort((a, b) => a.localeCompare(b, 'ja'));
}

/**
 * タグ絞り込み（複数選択）
 * @param {object} c カウンター
 * @param {Set<string>|string[]} tags 選択中のタグ（空 = すべて）
 * @param {'any'|'all'} mode any=どれかを含む / all=すべて含む
 */
export function matchTags(c, tags, mode = 'any') {
  const list = [...tags];
  if (!list.length) return true;
  return mode === 'all' ? list.every((t) => c.tags.includes(t)) : list.some((t) => c.tags.includes(t));
}

/** ユーザー指定順（order）での比較 */
export function byOrder(a, b) {
  return a.order - b.order;
}

// ---------- 集計 ----------
export function countOn(cid, day) {
  return state.recs.get(cid)?.get(day)?.length || 0;
}
export function total(cid) {
  return state.totals.get(cid) || 0;
}
export function yearCount(cid, year) {
  return state.yearTotals.get(cid)?.get(year) || 0;
}
export function monthCount(cid, year, month) {
  const k = `${year}-${String(month).padStart(2, '0')}`;
  return state.monthTotals.get(cid)?.get(k) || 0;
}
export function dayTotalAll(day) {
  return state.dayTotalsAll.get(day) || 0;
}
export function grandTotal() {
  let n = 0;
  for (const c of state.counters) n += total(c.id);
  return n;
}

/** 指定カウンター（null なら全体）の日別回数 */
export function dayCount(cid, day) {
  return cid ? countOn(cid, day) : dayTotalAll(day);
}

/** 期間 [start, end]（Date, 両端含む）の合計と1日の最高回数 */
export function rangeStats(cid, start, end) {
  let sum = 0;
  let max = 0;
  for (let d = start; d <= end; d = addDays(d, 1)) {
    const n = dayCount(cid, dayKey(d));
    sum += n;
    if (n > max) max = n;
  }
  return { sum, max };
}

/** 記録のある日付キーの一覧（cid 指定時はそのカウンター） */
export function recordedDays(cid) {
  if (cid) return [...(state.recs.get(cid)?.entries() || [])].filter(([, a]) => a.length).map(([k]) => k);
  return [...state.dayTotalsAll.keys()];
}

/** 年→月→日の階層データ（詳細画面用） */
export function hierarchy(cid) {
  const days = state.recs.get(cid);
  const years = new Map();
  if (days) {
    for (const [day, arr] of days) {
      if (!arr.length) continue;
      const y = Number(day.slice(0, 4));
      const m = Number(day.slice(5, 7));
      if (!years.has(y)) years.set(y, { year: y, total: 0, months: new Map() });
      const Y = years.get(y);
      Y.total += arr.length;
      if (!Y.months.has(m)) Y.months.set(m, { month: m, total: 0, days: [] });
      const M = Y.months.get(m);
      M.total += arr.length;
      M.days.push({ day, count: arr.length });
    }
  }
  return [...years.values()]
    .sort((a, b) => b.year - a.year) // 年は新しい順
    .map((Y) => ({
      ...Y,
      months: [...Y.months.values()]
        .sort((a, b) => a.month - b.month) // 月は時系列順
        .map((M) => ({ ...M, days: M.days.sort((a, b) => (a.day < b.day ? -1 : 1)) })),
    }));
}

/** その日の内訳（多い順、同数は並び順） */
export function dayBreakdown(day) {
  return state.counters
    .map((c) => ({ c, n: countOn(c.id, day) }))
    .filter((x) => x.n > 0)
    .sort((a, b) => b.n - a.n || byOrder(a.c, b.c));
}

/** 全体カレンダーの代表カウンター（最多、同数は並び順が早い方） */
export function topCounterOn(day) {
  let best = null;
  let bestN = 0;
  for (const c of [...state.counters].sort(byOrder)) {
    const n = countOn(c.id, day);
    if (n > bestN) {
      best = c;
      bestN = n;
    }
  }
  return best;
}

export function firstRecordYear(cid) {
  let min = null;
  const maps = cid ? [state.yearTotals.get(cid)] : [...state.yearTotals.values()];
  for (const m of maps) {
    if (!m) continue;
    for (const y of m.keys()) if (min === null || y < min) min = y;
  }
  return min;
}

// ---------- カウント操作 ----------
function tsForDay(day) {
  // 選択日の「現在時刻」を記録日時にする
  const d = parseDayKey(day);
  const now = new Date();
  d.setHours(now.getHours(), now.getMinutes(), now.getSeconds(), now.getMilliseconds());
  return d.getTime();
}

export async function increment(cid, day = state.selectedDay) {
  const rec = { counterId: cid, day, ts: tsForDay(day) };
  // 先にメモリへ反映して表示を即時更新し、その後保存する
  const tempId = 'tmp-' + uid();
  rec.id = tempId;
  indexRecord(rec, +1);
  emit({ type: 'count', cid, day });
  try {
    const { id, ...toSave } = rec;
    const realId = await db.addRecord(toSave);
    const arr = state.recs.get(cid)?.get(day);
    const item = arr?.find((x) => x.id === tempId);
    if (item) item.id = realId;
  } catch (e) {
    console.error(e);
    removeFromIndex(cid, day, tempId);
    emit({ type: 'count', cid, day });
    throw e;
  }
}

function removeFromIndex(cid, day, id) {
  const arr = state.recs.get(cid)?.get(day);
  if (!arr) return null;
  const i = arr.findIndex((x) => x.id === id);
  if (i < 0) return null;
  const [item] = arr.splice(i, 1);
  if (!arr.length) state.recs.get(cid).delete(day);
  indexRecord({ counterId: cid, day, id }, -1);
  return item;
}

/** 選択日の記録を1件減らす。0件なら false */
export async function decrement(cid, day = state.selectedDay) {
  const arr = state.recs.get(cid)?.get(day);
  if (!arr || !arr.length) return false;
  // 一番新しい記録を消す（保存中の仮IDは避ける）
  let target = null;
  for (let i = arr.length - 1; i >= 0; i--) {
    if (typeof arr[i].id === 'number') {
      target = arr[i];
      break;
    }
  }
  if (!target) return false;
  removeFromIndex(cid, day, target.id);
  emit({ type: 'count', cid, day });
  try {
    await db.del('records', target.id);
  } catch (e) {
    console.error(e);
  }
  return true;
}

/** 特定日の回数を指定値に合わせる */
export async function setDayCount(cid, day, n) {
  n = Math.max(0, Math.floor(n));
  let cur = countOn(cid, day);
  while (cur < n) {
    await increment(cid, day);
    cur++;
  }
  while (cur > n) {
    if (!(await decrement(cid, day))) break;
    cur--;
  }
}

// ---------- カウンター編集 ----------
export async function createCounter({ name, iconImageId, detailImageId, tags }) {
  const maxOrder = state.counters.reduce((m, c) => Math.max(m, c.order), -1);
  const c = normalizeCounter({
    id: uid(),
    name,
    iconImageId,
    detailImageId,
    tags,
    createdAt: Date.now(),
    order: maxOrder + 1,
  });
  await db.put('counters', c);
  state.counters.push(c);
  state.byId.set(c.id, c);
  emit({ type: 'counters' });
  return c;
}

export async function updateCounter(id, patch) {
  const c = state.byId.get(id);
  if (!c) return;
  const oldImages = [c.iconImageId, c.detailImageId];
  Object.assign(c, patch);
  await db.put('counters', c);
  // 使われなくなった画像を削除
  for (const img of oldImages) {
    if (img && img !== c.iconImageId && img !== c.detailImageId) await deleteImage(img);
  }
  emit({ type: 'counters', cid: id });
}

export async function deleteCounter(id) {
  const c = state.byId.get(id);
  if (!c) return;
  await db.deleteCounterCascade(c);
  for (const img of [c.iconImageId, c.detailImageId, ...c.gallery]) revokeImage(img);
  state.counters = state.counters.filter((x) => x.id !== id);
  state.byId.delete(id);
  const days = state.recs.get(id);
  if (days) for (const [day, arr] of days) bump(state.dayTotalsAll, day, -arr.length);
  state.recs.delete(id);
  state.totals.delete(id);
  state.yearTotals.delete(id);
  state.monthTotals.delete(id);
  emit({ type: 'counters' });
}

export async function saveOrder(ids) {
  ids.forEach((id, i) => {
    const c = state.byId.get(id);
    if (c) c.order = i;
  });
  // 並び替え対象外（絞り込みで非表示）だったものは後ろに
  let n = ids.length;
  for (const c of [...state.counters].sort(byOrder)) if (!ids.includes(c.id)) c.order = n++;
  state.counters.sort(byOrder);
  await db.putMany('counters', state.counters);
  emit({ type: 'counters' });
}

export async function setSetting(key, value) {
  state.settings[key] = value;
  await db.put('settings', { key, value });
  emit({ type: 'settings', key });
}

// ---------- 画像 ----------
/** 画像ファイルを縮小して保存し、画像IDを返す（トリミングなし） */
export async function saveImageFile(file, maxSize) {
  const blob = await resizeImage(file, maxSize);
  const id = uid();
  await db.put('images', { id, blob });
  return id;
}

const SOURCE_MAX = 2400; // トリミングし直せるよう保存しておく元画像の最大サイズ

/** 選んだ画像ファイルを、元画像として扱える大きさに縮小する */
export function prepareSource(file) {
  return resizeImage(file, SOURCE_MAX);
}

/**
 * トリミング済み画像を保存して画像IDを返す
 * @param {{blob:Blob, source?:Blob, crop?:object}} o
 */
export async function saveImage({ blob, source = null, crop = null }) {
  const id = uid();
  await db.put('images', { id, blob, source, crop });
  return id;
}

/** 画像の保存データ（元画像・トリミング設定を含む） */
export async function imageRecord(id) {
  return id ? (await db.get('images', id)) || null : null;
}

async function loadBitmap(file) {
  try {
    return await createImageBitmap(file);
  } catch {
    // createImageBitmap 非対応形式は <img> 経由で読む
    return new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = reject;
      img.src = URL.createObjectURL(file);
    });
  }
}

async function resizeImage(file, maxSize) {
  const bitmap = await loadBitmap(file);
  const w = bitmap.width;
  const h = bitmap.height;
  const scale = Math.min(1, maxSize / Math.max(w, h));
  const cw = Math.round(w * scale);
  const ch = Math.round(h * scale);
  const canvas = document.createElement('canvas');
  canvas.width = cw;
  canvas.height = ch;
  canvas.getContext('2d').drawImage(bitmap, 0, 0, cw, ch);
  if (bitmap.close) bitmap.close();
  return new Promise((resolve) => canvas.toBlob((b) => resolve(b || file), 'image/jpeg', 0.88));
}

export async function imageURL(id) {
  if (!id) return null;
  if (state.imageURLs.has(id)) return state.imageURLs.get(id);
  const row = await db.get('images', id);
  if (!row) return null;
  const url = URL.createObjectURL(row.blob);
  state.imageURLs.set(id, url);
  return url;
}
/** キャッシュ済みなら同期的に URL を返す */
export function imageURLSync(id) {
  return id ? state.imageURLs.get(id) || null : null;
}

/** 起動時に全画像の URL を用意しておく（一覧表示を速くするため） */
export async function preloadImages() {
  const ids = new Set();
  for (const c of state.counters) {
    if (c.iconImageId) ids.add(c.iconImageId);
  }
  await Promise.all([...ids].map((id) => imageURL(id)));
}

function revokeImage(id) {
  for (const key of [id, id + '#t']) {
    const url = state.imageURLs.get(key);
    if (url) URL.revokeObjectURL(url);
    state.imageURLs.delete(key);
  }
}
async function deleteImage(id) {
  revokeImage(id);
  await db.del('images', id);
}
export async function discardImage(id) {
  if (id) await deleteImage(id);
}

// ---------- ギャラリー ----------
const GALLERY_MAX = 1800; // 表示用
const THUMB_MAX = 420; // 一覧用サムネイル

/** 画像ファイルを複数まとめてギャラリーに追加。onProgress(done, total) */
export async function addGalleryImages(cid, files, onProgress) {
  const c = state.byId.get(cid);
  if (!c) return 0;
  const added = [];
  let i = 0;
  for (const f of files) {
    try {
      const blob = await resizeImage(f, GALLERY_MAX);
      const thumb = await resizeImage(blob, THUMB_MAX);
      const id = uid();
      await db.put('images', { id, blob, thumb });
      added.push(id);
    } catch (e) {
      console.error(e);
    }
    onProgress?.(++i, files.length);
  }
  if (added.length) {
    c.gallery = [...c.gallery, ...added];
    await db.put('counters', c);
    emit({ type: 'counters', cid });
  }
  return added.length;
}

/**
 * 画像をあとからトリミングし直す（同じ画像IDのまま差し替えるので、図鑑の入手状況やレア度はそのまま）
 * 最初に切り取るときは、今の画像を「元画像」として残し、何度でも元から切り直せるようにする
 */
export async function recropImage(cid, imgId, blob, crop) {
  const rec = await db.get('images', imgId);
  if (!rec) return;
  const source = rec.source || rec.blob;
  const thumb = rec.thumb ? await resizeImage(blob, THUMB_MAX) : null;
  await db.put('images', { ...rec, id: imgId, blob, thumb, source, crop });
  revokeImage(imgId);
  emit({ type: 'counters', cid });
}

export async function removeGalleryImage(cid, imgId) {
  const c = state.byId.get(cid);
  if (!c) return;
  c.gallery = c.gallery.filter((x) => x !== imgId);
  delete c.rarity[imgId];
  await db.put('counters', c);
  await deleteImage(imgId);
  emit({ type: 'counters', cid });
}

/**
 * 画像の「指紋」（dHash 64bit を [上32bit, 下32bit] で）。かぶっている画像を探すのに使う。
 * 切り取る前の元画像から作るので、切り取り方が違う同じ写真も見つけやすい。一度作ったら保存しておく
 */
export async function imageHash(id) {
  const rec = await db.get('images', id);
  if (!rec) return null;
  if (rec.dh && rec.cs) return { dh: rec.dh, cs: rec.cs };
  const src = rec.source || rec.thumb || rec.blob;
  let bmp;
  try {
    bmp = await createImageBitmap(src);
  } catch {
    return null;
  }
  // まず 32x32 に縮めてから 9x8 に（縮め方の違いによるブレを減らす）
  const c1 = document.createElement('canvas');
  c1.width = c1.height = 32;
  const x1 = c1.getContext('2d', { willReadFrequently: true });
  x1.imageSmoothingQuality = 'high';
  x1.drawImage(bmp, 0, 0, 32, 32);
  bmp.close?.();
  const c2 = document.createElement('canvas');
  c2.width = 9;
  c2.height = 8;
  const x2 = c2.getContext('2d', { willReadFrequently: true });
  x2.imageSmoothingQuality = 'high';
  x2.drawImage(c1, 0, 0, 9, 8);
  const px = x2.getImageData(0, 0, 9, 8).data;
  const g = (x, y) => {
    const i = (y * 9 + x) * 4;
    return px[i] * 0.299 + px[i + 1] * 0.587 + px[i + 2] * 0.114;
  };
  let hi = 0;
  let lo = 0;
  for (let y = 0; y < 8; y++)
    for (let x = 0; x < 8; x++) {
      const bit = g(x, y) < g(x + 1, y) ? 1 : 0;
      const n = y * 8 + x;
      if (n < 32) hi = (hi | (bit << n)) >>> 0;
      else lo = (lo | (bit << (n - 32))) >>> 0;
    }
  const dh = [hi, lo];
  // 色の特徴：4x4 に分けた平均色（形が似ていても色が違う画像を見分ける）
  const c3 = document.createElement('canvas');
  c3.width = c3.height = 4;
  const x3 = c3.getContext('2d', { willReadFrequently: true });
  x3.imageSmoothingQuality = 'high';
  x3.drawImage(c1, 0, 0, 4, 4);
  const cs = [...x3.getImageData(0, 0, 4, 4).data].filter((_, i) => i % 4 !== 3);
  await db.put('images', { ...rec, dh, cs });
  return { dh, cs };
}

/** ギャラリー画像の並びを変える（先頭へ移動など） */
export async function setGallery(cid, ids) {
  const c = state.byId.get(cid);
  if (!c) return;
  c.gallery = ids;
  await db.put('counters', c);
  emit({ type: 'counters', cid });
}

/** サムネイル URL（無ければ本体） */
export async function thumbURL(id) {
  if (!id) return null;
  const key = id + '#t';
  if (state.imageURLs.has(key)) return state.imageURLs.get(key);
  const row = await db.get('images', id);
  if (!row) return null;
  const url = URL.createObjectURL(row.thumb || row.blob);
  state.imageURLs.set(key, url);
  return url;
}

/** ランダム表示に使える画像一覧（ギャラリー＋アイコン＋詳細画像、重複なし） */
export function imagesOf(c) {
  const ids = [...c.gallery];
  for (const x of [c.detailImageId, c.iconImageId]) if (x && !ids.includes(x)) ids.push(x);
  return ids;
}

// ---------- ガチャ ----------
function normalizeTiers(t) {
  const def = DEFAULT_SETTINGS.gachaTiers;
  const arr = Array.isArray(t) ? t : [];
  return def.map((d) => {
    const u = arr.find((x) => x && x.id === d.id) || {};
    const rate = Number(u.rate);
    return { id: d.id, name: typeof u.name === 'string' && u.name.trim() ? u.name.trim().slice(0, 12) : d.name, rate: Number.isFinite(rate) && rate >= 0 ? rate : d.rate };
  });
}
export const tiers = () => state.settings.gachaTiers;
export const lowestTierId = () => tiers()[tiers().length - 1].id;
export const tierName = (id) => tiers().find((t) => t.id === id)?.name ?? id;

/** 画像のレア度（'off' = 出さない） */
export function rarityOf(c, imgId) {
  const r = c.rarity[imgId];
  if (r === 'off') return 'off';
  return tiers().some((t) => t.id === r) ? r : lowestTierId();
}

export async function setRarity(cid, imgIds, tierId) {
  const c = state.byId.get(cid);
  if (!c) return;
  for (const id of [].concat(imgIds)) {
    if (tierId === lowestTierId()) delete c.rarity[id];
    else c.rarity[id] = tierId;
  }
  await db.put('counters', c);
  emit({ type: 'gacha', cid });
}

export async function setTiers(list) {
  await setSetting('gachaTiers', normalizeTiers(list));
}

/** ガチャの対象（タグで絞り込み可）。{c, img, tier} の配列 */
export function gachaPool(tagSet = new Set(), tagMode = 'any') {
  const out = [];
  for (const c of state.counters) {
    if (!matchTags(c, tagSet, tagMode)) continue;
    for (const img of imagesOf(c)) {
      const tier = rarityOf(c, img);
      if (tier !== 'off') out.push({ c, img, tier });
    }
  }
  return out;
}

/** 実際の排出率（画像が1枚もないレア度は除いて、残りの確率を合計100%に合わせる） */
export function effectiveRates(pool) {
  const has = new Set(pool.map((p) => p.tier));
  const active = tiers().filter((t) => has.has(t.id) && t.rate > 0);
  const sum = active.reduce((a, t) => a + t.rate, 0);
  const out = {};
  for (const t of tiers()) out[t.id] = sum > 0 && active.includes(t) ? (t.rate / sum) * 100 : 0;
  // 確率が全部0のときは、画像があるレア度を均等に
  if (sum === 0 && has.size) for (const t of tiers()) if (has.has(t.id)) out[t.id] = 100 / has.size;
  return out;
}

// ---------- コレクション ----------
/** そのカウンターのカード（アイコン＋ギャラリーなど。ガチャから除外した画像は含まない） */
export function cardsOf(c) {
  return imagesOf(c).filter((img) => rarityOf(c, img) !== 'off');
}
export const ownedCount = (img) => state.settings.gachaOwned[img] || 0;
export const isOwned = (img) => ownedCount(img) > 0;

/** カウンターの集め具合 */
export function completionOf(c) {
  const cards = cardsOf(c);
  const owned = cards.filter(isOwned).length;
  return { owned, total: cards.length, complete: cards.length > 0 && owned === cards.length };
}

/** 全体の集め具合（タグで絞り込み可） */
export function completionAll(tagSet = new Set(), tagMode = 'any') {
  let owned = 0;
  let total = 0;
  let completeCounters = 0;
  let counters = 0;
  for (const c of state.counters) {
    if (!matchTags(c, tagSet, tagMode)) continue;
    const r = completionOf(c);
    if (!r.total) continue;
    counters++;
    owned += r.owned;
    total += r.total;
    if (r.complete) completeCounters++;
  }
  return { owned, total, counters, completeCounters, complete: total > 0 && owned === total };
}

/**
 * 引いた結果を入手済みにする
 * @returns {{isNew:boolean[], completed:object[], allComplete:boolean}} NEW判定と、今回コンプしたカウンター
 */
export async function markOwned(results) {
  const before = new Map(state.counters.map((c) => [c.id, completionOf(c).complete]));
  const allBefore = completionAll().complete;
  const owned = { ...state.settings.gachaOwned };
  const isNew = results.map((r) => {
    const n = owned[r.img] || 0;
    owned[r.img] = n + 1;
    return n === 0;
  });
  // 同じ10連の中で同じカードが2回出たら、2枚目は NEW にしない（上で数えているので自然にそうなる）
  await setSetting('gachaOwned', owned);
  // 履歴（新しい順）。10連はまとめて同じ時刻・同じ回にする
  const t = Date.now();
  const batch = results.map((r, i) => ({ cid: r.c.id, img: r.img, tier: r.tier, t, n: results.length, isNew: isNew[i] }));
  await setSetting('gachaHistory', [...batch, ...state.settings.gachaHistory].slice(0, GACHA_HISTORY_MAX));
  const completed = [...new Set(results.map((r) => r.c.id))]
    .map((id) => state.byId.get(id))
    .filter((c) => c && !before.get(c.id) && completionOf(c).complete);
  return { isNew, completed, allComplete: !allBefore && completionAll().complete };
}

const GACHA_HISTORY_MAX = 500;

export async function resetCollection() {
  await setSetting('gachaOwned', {});
  await setSetting('gachaHistory', []);
}

/** n 回引く */
export function pull(n, pool) {
  if (!pool.length) return [];
  const rates = effectiveRates(pool);
  const byTier = new Map();
  for (const p of pool) {
    if (!byTier.has(p.tier)) byTier.set(p.tier, []);
    byTier.get(p.tier).push(p);
  }
  const res = [];
  for (let i = 0; i < n; i++) {
    let r = Math.random() * 100;
    let tierId = null;
    for (const t of tiers()) {
      if (!rates[t.id]) continue;
      tierId = t.id;
      if (r < rates[t.id]) break;
      r -= rates[t.id];
    }
    const list = byTier.get(tierId);
    res.push(list[Math.floor(Math.random() * list.length)]);
  }
  return res;
}

// ---------- バックアップ ----------
function blobToDataURL(blob) {
  return new Promise((resolve, reject) => {
    const fr = new FileReader();
    fr.onload = () => resolve(fr.result);
    fr.onerror = reject;
    fr.readAsDataURL(blob);
  });
}

export async function exportBackup() {
  const [counters, records, images, settings] = await Promise.all([
    db.getAll('counters'),
    db.getAll('records'),
    db.getAll('images'),
    db.getAll('settings'),
  ]);
  const imgs = [];
  for (const im of images) {
    imgs.push({
      id: im.id,
      data: await blobToDataURL(im.blob),
      source: im.source ? await blobToDataURL(im.source) : null,
      crop: im.crop ?? null,
      thumb: im.thumb ? await blobToDataURL(im.thumb) : null,
    });
  }
  return {
    app: 'counter',
    version: DATA_VERSION,
    exportedAt: new Date().toISOString(),
    counters,
    records: records.map(({ id, ...r }) => r),
    images: imgs,
    settings,
  };
}

export async function importBackup(data) {
  if (!data || data.app !== 'counter' || !Array.isArray(data.counters)) {
    throw new Error('このファイルはカウンターのバックアップではありません');
  }
  await db.clearAll();
  await db.putMany('counters', data.counters.map(normalizeCounter));
  for (const im of data.images || []) {
    const blob = await (await fetch(im.data)).blob();
    const source = im.source ? await (await fetch(im.source)).blob() : null;
    const thumb = im.thumb ? await (await fetch(im.thumb)).blob() : null;
    await db.put('images', { id: im.id, blob, source, crop: im.crop ?? null, thumb });
  }
  const recs = (data.records || []).filter((r) => r && r.counterId && typeof r.day === 'string');
  for (const r of recs) await db.addRecord({ counterId: r.counterId, day: r.day, ts: r.ts ?? parseDayKey(r.day).getTime() });
  await db.putMany('settings', (data.settings || []).filter((s) => s && s.key in DEFAULT_SETTINGS));
}
