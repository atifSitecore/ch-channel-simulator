import { useEffect, useRef, useState } from 'react';
import { drawCreative, encode, loadImage, renditionUrl } from '../core/render';
import type { Asset, Format, Phase } from '../core/types';

export interface CreativeProps {
  format: Format;
  asset: Asset;
  logo?: string;
  brandName: string;
  brandColor: string;
  headline: string;
  sub: string;
  cta: string;
  pill?: string;
  rtl: boolean;
  phase: Phase;
  /** Display box the creative must fit in, in CSS pixels. */
  maxW: number;
  maxH: number;
  /** Inside a post frame: no trim marks. */
  bare?: boolean;
  onMeasured?: (m: Measure) => void;
}

export interface Measure {
  kb?: number;
  w: number;
  h: number;
  cdn: boolean;
  error?: string;
  exportable: boolean;
}

export function displaySize(f: Format, maxW: number, maxH: number) {
  const s = Math.min(maxW / f.w, maxH / f.h, 1);
  return { w: Math.round(f.w * s), h: Math.round(f.h * s), s };
}

/** One creative, drawn on a canvas at screen resolution with the same code as the export. */
export function Creative(p: CreativeProps) {
  const ref = useRef<HTMLCanvasElement>(null);
  const [state, setState] = useState<'loading' | 'ready' | 'error'>('loading');
  const { w, h, s } = displaySize(p.format, p.maxW, p.maxH);
  const url = renditionUrl(p.asset, p.format);

  useEffect(() => {
    let dead = false;
    setState('loading');
    Promise.all([
      url ? loadImage(url).catch(() => undefined) : Promise.resolve(undefined),
      p.logo ? loadImage(p.logo).catch(() => undefined) : Promise.resolve(undefined),
    ]).then(async ([img, logo]) => {
      if (dead || !ref.current) return;
      const input = { format: p.format, image: img, logo, brandName: p.brandName, brandColor: p.brandColor, headline: p.headline, sub: p.sub, cta: p.cta, pill: p.pill, rtl: p.rtl };
      drawCreative(ref.current, input, Math.min(1, s * (window.devicePixelRatio || 1)));
      setState(img ? 'ready' : 'error');
      if (!p.onMeasured) return;
      // Weigh the creative at true size, the way the channel receives it.
      const full = document.createElement('canvas');
      drawCreative(full, input, 1);
      const blob = await encode(full, p.format);
      if (dead) return;
      p.onMeasured({ kb: blob ? blob.size / 1024 : undefined, w: full.width, h: full.height, cdn: p.asset.transformable, exportable: !!blob, error: img ? undefined : 'Image could not be loaded' });
    });
    return () => {
      dead = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [url, p.logo, p.headline, p.sub, p.cta, p.pill, p.rtl, p.brandColor, p.brandName, w, h]);

  return (
    <div className={p.bare ? 'ccs-bare' : 'ccs-trim'} style={{ width: p.bare ? w : w + 20 }}>
      {!p.bare && <span className="tm" aria-hidden="true" />}
      <canvas
        ref={ref}
        style={{ width: w, height: h }}
        role="img"
        aria-label={`${p.format.name} creative: ${p.headline}`}
        className={state === 'loading' ? 'ccs-skel' : undefined}
      />
      {p.phase.k === 'blocked' || p.phase.k === 'withdrawn' ? (
        <div className={`ccs-veil ${p.phase.k}`}>{w > 200 && h > 60 ? p.phase.msg : p.phase.k === 'blocked' ? 'Not approved' : 'Withdrawn'}</div>
      ) : p.phase.k === 'scheduled' && h > 40 ? (
        <div className="ccs-flag">Scheduled</div>
      ) : null}
    </div>
  );
}
