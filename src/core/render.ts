import type { Asset, Format } from './types';

/** URL for the background image of one format. Public links are cropped by the Content Hub CDN. */
export function renditionUrl(a: Asset, f: Format): string | undefined {
  if (!a.src) return undefined;
  if (!a.transformable) return a.src;
  const p = new URLSearchParams({ width: String(f.w), height: String(f.h), fit: 'cover', quality: String(f.q ?? 82), transform: 'true' });
  return a.src + (a.src.includes('?') ? '&' : '?') + p.toString();
}

const imgCache = new Map<string, Promise<HTMLImageElement>>();

/** Load an image with CORS so the canvas stays exportable. Retries, because first transforms can 502. */
export function loadImage(src: string, tries = 4): Promise<HTMLImageElement> {
  if (!imgCache.has(src)) {
    const attempt = (n: number): Promise<HTMLImageElement> =>
      new Promise<HTMLImageElement>((ok, ko) => {
        const i = new Image();
        i.crossOrigin = 'anonymous';
        i.decoding = 'async';
        i.onload = () => ok(i);
        i.onerror = () => ko(new Error('Image failed to load'));
        i.src = n ? src + (src.includes('?') ? '&' : '?') + 'r=' + n : src;
      }).catch((e) => (n + 1 < tries ? new Promise((z) => setTimeout(z, 900 * (n + 1))).then(() => attempt(n + 1)) : Promise.reject(e)));
    const p = attempt(0);
    p.catch(() => imgCache.delete(src));
    imgCache.set(src, p);
  }
  return imgCache.get(src)!;
}

export interface CreativeInput {
  format: Format;
  image?: HTMLImageElement;
  logo?: HTMLImageElement;
  brandName: string;
  brandColor: string;
  headline: string;
  sub: string;
  cta: string;
  pill?: string;
  rtl: boolean;
  fontFamily?: string;
}

/** Draw `img` so it covers the box, centred, like CSS object-fit: cover. */
function cover(x: CanvasRenderingContext2D, img: HTMLImageElement, W: number, H: number) {
  const s = Math.max(W / img.naturalWidth, H / img.naturalHeight);
  const w = img.naturalWidth * s, h = img.naturalHeight * s;
  x.drawImage(img, (W - w) / 2, (H - h) / 2, w, h);
}

function wrap(x: CanvasRenderingContext2D, t: string, maxW: number, maxLines = 4): string[] {
  const words = t.split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let cur = '';
  for (const w of words) {
    const next = cur ? cur + ' ' + w : w;
    if (x.measureText(next).width > maxW && cur) {
      lines.push(cur);
      cur = w;
    } else cur = next;
  }
  if (cur) lines.push(cur);
  return lines.length > maxLines ? clamp(lines, maxLines) : lines;
}

/** Keep `n` lines and mark the cut with an ellipsis on the last kept line. */
function clamp(lines: string[], n: number): string[] {
  const kept = lines.slice(0, n);
  kept[n - 1] = kept[n - 1].replace(/[\s,.;:]*$/, '') + '…';
  return kept;
}

function plate(x: CanvasRenderingContext2D, c: CreativeInput, px: number, py: number, w: number, h: number, r: number) {
  x.fillStyle = '#fff';
  x.beginPath();
  x.roundRect(px, py, w, h, r);
  x.fill();
  if (c.logo) {
    const ratio = c.logo.naturalWidth / Math.max(1, c.logo.naturalHeight);
    let lw = w * 0.82, lh = lw / ratio;
    if (lh > h * 0.7) { lh = h * 0.7; lw = lh * ratio; }
    x.drawImage(c.logo, px + (w - lw) / 2, py + (h - lh) / 2, lw, lh);
  } else {
    x.fillStyle = c.brandColor;
    x.font = `700 ${h * 0.46}px ${c.fontFamily}`;
    x.textAlign = 'center';
    x.textBaseline = 'middle';
    x.fillText(c.brandName, px + w / 2, py + h / 2, w * 0.9);
  }
}

function button(x: CanvasRenderingContext2D, c: CreativeInput, label: string, cx: number, cy: number, fs: number, alignEnd: boolean) {
  x.font = `700 ${fs}px ${c.fontFamily}`;
  const w = x.measureText(label).width + fs * 2.2, h = fs * 2.1;
  const left = alignEnd ? cx - w : cx;
  x.fillStyle = c.brandColor;
  x.beginPath();
  x.roundRect(left, cy, w, h, h / 2);
  x.fill();
  x.fillStyle = '#fff';
  x.textAlign = 'center';
  x.textBaseline = 'middle';
  x.fillText(label, left + w / 2, cy + h / 2 + fs * 0.04);
  return h;
}

/**
 * Draw one creative at `scale` (1 = true channel size). The same code draws the on-screen
 * preview and the exported PNG, so what you see is what ships.
 */
export function drawCreative(cv: HTMLCanvasElement, c: CreativeInput, scale = 1) {
  const f = c.format, W = f.w, H = f.h, mn = Math.min(W, H), rtl = c.rtl;
  c.fontFamily ??= '"Segoe UI", "Noto Sans Arabic", Tahoma, Arial, sans-serif';
  cv.width = Math.round(W * scale);
  cv.height = Math.round(H * scale);
  const x = cv.getContext('2d')!;
  x.setTransform(scale, 0, 0, scale, 0, 0);
  x.direction = rtl ? 'rtl' : 'ltr';

  x.fillStyle = '#2a2d33';
  x.fillRect(0, 0, W, H);
  if (c.image) cover(x, c.image, W, H);

  const startX = (pad: number) => (rtl ? W - pad : pad);
  const align: CanvasTextAlign = rtl ? 'right' : 'left';

  if (f.lay === 'strip') {
    const g = x.createLinearGradient(rtl ? W : 0, 0, rtl ? 0 : W, 0);
    g.addColorStop(0, 'rgba(0,0,0,.8)');
    g.addColorStop(0.6, 'rgba(0,0,0,.5)');
    g.addColorStop(1, 'rgba(0,0,0,.08)');
    x.fillStyle = g;
    x.fillRect(0, 0, W, H);
    const pad = H * 0.16, ph = H - 2 * pad, pw = ph * 3.2;
    plate(x, c, rtl ? W - pad - pw : pad, pad, pw, ph, H * 0.08);
    const ctaFs = H * 0.22;
    x.font = `700 ${ctaFs}px ${c.fontFamily}`;
    const ctaW = x.measureText(c.cta).width + ctaFs * 2.2;
    button(x, c, c.cta, rtl ? pad : W - pad, (H - ctaFs * 2.1) / 2, ctaFs, !rtl);
    if (W >= 500) {
      const room = W - pw - ctaW - pad * 5;
      x.font = `700 ${H * 0.24}px ${c.fontFamily}`;
      x.fillStyle = '#fff';
      x.textAlign = align;
      x.textBaseline = 'middle';
      const t = wrap(x, c.headline, room, 1)[0] ?? '';
      x.fillText(t, rtl ? W - pad * 2 - pw : pad * 2 + pw, H / 2, room);
    }
    return;
  }

  const side = f.lay === 'hero' || f.lay === 'wide';
  const g = side ? x.createLinearGradient(rtl ? W : 0, 0, rtl ? 0 : W, 0) : x.createLinearGradient(0, 0, 0, H);
  if (side) {
    g.addColorStop(0, 'rgba(0,0,0,.74)');
    g.addColorStop(0.42, 'rgba(0,0,0,.4)');
    g.addColorStop(0.65, 'rgba(0,0,0,0)');
  } else {
    g.addColorStop(0, 'rgba(0,0,0,.62)');
    g.addColorStop(0.42, 'rgba(0,0,0,.28)');
    g.addColorStop(0.62, 'rgba(0,0,0,0)');
  }
  x.fillStyle = g;
  x.fillRect(0, 0, W, H);

  const pad = mn * 0.065;
  const pw = Math.max(W * 0.2, mn * 0.26), ph = pw * 0.32;
  plate(x, c, rtl ? W - pad - pw : pad, pad, pw, ph, ph * 0.18);

  const hs = f.lay === 'mpu' ? 0.105 : f.lay === 'tall' ? 0.085 : f.lay === 'hero' ? 0.094 : 0.1;
  const tw = side ? W * 0.44 : W - 2 * pad;
  const tx = startX(pad);
  const showSub = f.lay !== 'mpu' && !!c.sub;
  x.textAlign = align;

  // Lay the text block out, shrinking the type until it fits: top-down under the logo for
  // portrait and square, bottom-up in the shaded side for landscape.
  const room = side ? H - pad * 2 - ph - mn * 0.04 : H - (pad + ph + mn * 0.05) - pad;
  const layout = (fs: number) => {
    x.font = `700 ${fs}px ${c.fontFamily}`;
    const hl = wrap(x, c.headline, tw, 8);
    x.font = `400 ${fs * 0.5}px ${c.fontFamily}`;
    const sl = showSub ? wrap(x, c.sub, tw, side ? 2 : 3) : [];
    const pillH = fs * 0.4 * 1.9, ctaH = fs * 0.42 * 2.1;
    const blockH = (c.pill ? pillH + fs * 0.4 : 0) + hl.length * fs * 1.1 + (sl.length ? fs * 0.25 + sl.length * fs * 0.5 * 1.3 : 0) + fs * 0.55 + ctaH;
    return { fs, hl, sl, blockH };
  };
  const maxHL = f.lay === 'mpu' ? 2 : 3;
  let L = layout(mn * hs);
  for (let i = 0; i < 14 && (L.blockH > room || L.hl.length > maxHL); i++) L = layout(L.fs * 0.93);
  if (L.hl.length > maxHL) L = { ...L, hl: clamp(L.hl, maxHL) };
  if (L.blockH > room && L.sl.length) L = { ...L, sl: [], blockH: L.blockH - (L.fs * 0.25 + L.sl.length * L.fs * 0.65) };
  const { fs, hl, sl, blockH } = L;
  const pillFs = fs * 0.4, pillH = pillFs * 1.9;
  const ctaFs = fs * 0.42;
  let y = side ? H - pad - blockH : pad + ph + mn * 0.05;

  if (c.pill) {
    x.font = `600 ${pillFs}px ${c.fontFamily}`;
    const pwid = Math.min(x.measureText(c.pill).width + pillFs * 1.4, tw);
    x.fillStyle = 'rgba(255,255,255,.94)';
    x.beginPath();
    x.roundRect(rtl ? tx - pwid : tx, y, pwid, pillH, pillH * 0.22);
    x.fill();
    x.fillStyle = '#15171a';
    x.textBaseline = 'middle';
    x.fillText(c.pill, rtl ? tx - pillFs * 0.7 : tx + pillFs * 0.7, y + pillH / 2, pwid - pillFs * 1.4);
    y += pillH + fs * 0.4;
  }
  x.textBaseline = 'alphabetic';
  x.fillStyle = '#fff';
  x.font = `700 ${fs}px ${c.fontFamily}`;
  x.shadowColor = 'rgba(0,0,0,.25)';
  x.shadowBlur = fs * 0.15;
  for (const l of hl) {
    y += fs * 1.1;
    x.fillText(l, tx, y - fs * 0.18);
  }
  if (sl.length) {
    y += fs * 0.25;
    x.font = `400 ${fs * 0.5}px ${c.fontFamily}`;
    for (const l of sl) {
      y += fs * 0.5 * 1.3;
      x.fillText(l, tx, y - fs * 0.1);
    }
  }
  x.shadowBlur = 0;
  y += fs * 0.55;
  button(x, c, c.cta, tx, y, ctaFs, rtl);
}

/** Encode the creative as the channel would receive it and report its weight. */
export function encode(cv: HTMLCanvasElement, f: Format): Promise<Blob | null> {
  return new Promise((ok) => {
    try {
      cv.toBlob((b) => ok(b), 'image/jpeg', (f.q ?? 82) / 100);
    } catch {
      ok(null); // canvas tainted by an image without CORS
    }
  });
}
