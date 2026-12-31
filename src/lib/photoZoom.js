export const MIN_ZOOM = 1;
export const MAX_ZOOM = 5;
export const FIT = Object.freeze({ scale: 1, x: 0, y: 0 });
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
export function clampPhoto(view, { width, height, imageWidth, imageHeight }) {
  const scale = clamp(Number.isFinite(view.scale) ? view.scale : 1, MIN_ZOOM, MAX_ZOOM);
  const bx = Math.max(0, (imageWidth * scale - width) / 2);
  const by = Math.max(0, (imageHeight * scale - height) / 2);
  return { scale, x: bx===0 ? 0 : clamp(Number.isFinite(view.x) ? view.x : 0, -bx, bx), y: by===0 ? 0 : clamp(Number.isFinite(view.y) ? view.y : 0, -by, by) };
}
// Keep the photo point beneath the gesture focal point stable; stage coordinates are center-relative.
export function photoZoom(view, scale, geometry, from = {x:0,y:0}, to = from) {
  const next = clamp(scale, MIN_ZOOM, MAX_ZOOM), ratio = next / view.scale;
  return clampPhoto({scale: next, x: to.x - (from.x - view.x) * ratio, y: to.y - (from.y - view.y) * ratio}, geometry);
}
export function photoPan(view, dx, dy, geometry) {
  return clampPhoto({...view, x: view.x + dx, y: view.y + dy}, geometry);
}
