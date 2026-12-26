// 画面の「戻る」。履歴がない（直接開いた・再読み込みした）ときも、ひとつ前の画面へ確実に戻す
let impl = () => history.back();
export function back() {
  impl();
}
export function setBackImpl(fn) {
  impl = fn;
}
