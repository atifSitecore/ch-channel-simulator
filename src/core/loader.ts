import type { ChApi, ChEntity } from './api';
import { idOf, toPath } from './api';
import type { SimConfig } from './config';
import type { Asset, Campaign, CampaignData, Channel, Copy, Offer } from './types';

/* ---------- property helpers ---------- */

const text = (v: unknown): string => {
  if (v == null) return '';
  if (typeof v === 'string') return v;
  if (typeof v === 'number' || typeof v === 'boolean') return String(v);
  if (typeof v === 'object') {
    const o = v as Record<string, unknown>;
    if (typeof o['en-US'] === 'string') return o['en-US'] as string;
    if (o.labels) return text(o.labels);
    const first = Object.values(o).find((x) => typeof x === 'string');
    return (first as string) ?? '';
  }
  return '';
};

/** First non-empty property among names. A leading * matches any prefix ("*_Title"). */
export function pick(props: Record<string, unknown>, names: string[]): string {
  for (const n of names) {
    if (n.startsWith('*')) {
      const suffix = n.slice(1);
      const key = Object.keys(props).find((k) => k.endsWith(suffix) && text(props[k]).trim());
      if (key) return text(props[key]);
    } else if (text(props[n]).trim()) return text(props[n]);
  }
  return '';
}

export const stripHtml = (s: string) =>
  s.replace(/<\s*br\s*\/?>/gi, '\n').replace(/<\/p>/gi, '\n').replace(/<[^>]+>/g, '').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/\n{2,}/g, '\n').trim();

const RTL_LANGS = new Set(['ar', 'he', 'fa', 'ur']);
const ARABIC = /[\u0590-\u08FF]/;

/** A readable label for a taxonomy or option entity, whatever its schema. */
export function labelOf(e: ChEntity): string {
  const p = e.properties ?? {};
  const named = Object.keys(p).find((k) => /(Label|Name|Value|Title)$/.test(k) && text(p[k]).trim());
  return named ? text(p[named]) : e.identifier;
}

const IMAGE = /\.(jpe?g|png|webp|gif|tiff?|avif|bmp|heic|psd)$/i;

const KIND_ORDER = (k: string) => ['Ad', 'Social post', 'Email', 'Article'].indexOf(k) >>> 0;

/** Relation targets, using values Content Hub already inlined in the entity when it did. */
async function rel(api: ChApi, e: ChEntity, name: string, fresh: boolean): Promise<{ id: number; properties?: Record<string, unknown> }[]> {
  const r = e.relations?.[name] as any;
  const list = r && (r.children ?? r.parents ?? (r.parent ? [r.parent] : r.child ? [r.child] : undefined));
  if (list) return list.map((x: any) => ({ id: idOf(x.href), properties: x.properties }));
  return (await api.related(e.id, name, fresh)).map((id) => ({ id }));
}

/** Entities on the child side of a relation from `parentId`, in one query. Falls back to one read per id. */
async function children(api: ChApi, definition: string | undefined, relation: string, parentId: number, fresh: boolean): Promise<ChEntity[]> {
  if (definition) {
    try {
      const items = await api.query(`Definition.Name=='${definition}' AND Parent('${relation}').id==${parentId}`);
      if (items.length) return items;
    } catch {
      /* fall through */
    }
  }
  const ids = await api.related(parentId, relation, fresh);
  return (await Promise.all(ids.map((i) => api.entity(i, fresh).catch(() => null)))).filter(Boolean) as ChEntity[];
}

export const normStatus = (s: string) => s.replace(/\s+/g, '');

/* ---------- campaigns ---------- */

export async function listCampaigns(api: ChApi, cfg: SimConfig): Promise<Campaign[]> {
  const items = await api.query(`Definition.Name=='${cfg.campaign.definition}'`);
  return items
    .map((e) => toCampaign(e, cfg))
    .sort((a, b) => (b.start ?? '').localeCompare(a.start ?? ''));
}

function toCampaign(e: ChEntity, cfg: SimConfig): Campaign {
  const p = e.properties ?? {};
  return {
    id: e.id,
    name: pick(p, cfg.campaign.name) || e.identifier,
    start: pick(p, cfg.campaign.start) || undefined,
    end: pick(p, cfg.campaign.end) || undefined,
    brief: stripHtml(pick(p, cfg.campaign.brief)) || undefined,
  };
}

/* ---------- one campaign, fully resolved ---------- */

export async function loadCampaign(api: ChApi, cfg: SimConfig, id: number, fresh = false): Promise<CampaignData> {
  const ce = await api.entity(id, fresh);
  const campaign = toCampaign(ce, cfg);

  const [assetEs, masterIds, contentEs, offerEs, channelEs] = await Promise.all([
    children(api, 'M.Asset', cfg.campaign.assetRelation, id, fresh),
    cfg.campaign.masterAssetRelation ? api.related(id, cfg.campaign.masterAssetRelation, fresh) : Promise.resolve([] as number[]),
    children(api, 'M.Content', cfg.campaign.contentRelation, id, fresh),
    cfg.offer ? children(api, cfg.offer.definition, cfg.offer.campaignRelation, id, fresh) : Promise.resolve([]),
    cfg.channel ? children(api, cfg.channel.definition, cfg.channel.campaignRelation, id, fresh) : Promise.resolve([]),
  ]);

  const [assets, copy] = await Promise.all([
    Promise.all(assetEs.map((a) => loadAsset(api, cfg, a, masterIds.includes(a.id), fresh).catch(() => null))),
    Promise.all(contentEs.map((c) => loadCopy(api, cfg, c, fresh).catch(() => null))),
  ]);
  const offers = offerEs.map((o) => toOffer(cfg, o)).filter(Boolean) as Offer[];
  const channels = channelEs.map((c) => toChannel(cfg, c)).filter(Boolean) as Channel[];

  return {
    campaign,
    assets: (assets.filter(Boolean) as Asset[]).sort((a, b) => Number(!!b.isMaster) - Number(!!a.isMaster) || a.title.localeCompare(b.title)),
    copy: (copy.filter(Boolean) as Copy[]).sort((a, b) => KIND_ORDER(a.kind) - KIND_ORDER(b.kind) || (a.culture ?? a.lang).localeCompare(b.culture ?? b.lang)),
    offers,
    channels,
    loadedAt: new Date().toISOString(),
  };
}

async function loadAsset(api: ChApi, cfg: SimConfig, e: ChEntity, isMaster: boolean, fresh: boolean): Promise<Asset | null> {
  const id = e.id;
  const p = e.properties ?? {};
  const fileName = text(p.FileName);
  const rend = e.renditions ?? {};
  if (fileName && !IMAGE.test(fileName) && !rend[cfg.asset.thumbRendition]) return null;

  const [statusR, marketR, links, offerR] = await Promise.all([
    rel(api, e, cfg.asset.statusRelation, fresh),
    cfg.asset.marketRelation ? rel(api, e, cfg.asset.marketRelation, fresh) : Promise.resolve([]),
    children(api, 'M.PublicLink', 'AssetToPublicLink', id, fresh).catch(() => [] as ChEntity[]),
    cfg.offer?.assetRelation ? rel(api, e, cfg.offer.assetRelation, fresh) : Promise.resolve([]),
  ]);

  let status = 'Unknown';
  if (statusR[0]) {
    const inline = statusR[0].properties && text(statusR[0].properties.StatusValue);
    status = inline || (await api.entity(statusR[0].id)).identifier.split('.').pop() || 'Unknown';
  }
  const markets = await Promise.all(marketR.map(async (m) => labelOf(await api.entity(m.id))));

  // Prefer an active, uncropped public link on the original. Those accept width/height/fit transforms.
  const usable = links.filter((l) => l.public_link && !l.properties?.IsDisabled && (l.properties?.Status ?? 'Completed') === 'Completed');
  const score = (l: ChEntity) =>
    (l.properties?.Resource === cfg.asset.publicLinkResource ? 2 : 0) + (l.properties?.ConversionConfiguration?.cropping_configuration ? 0 : 1);
  const best = usable.sort((a, b) => score(b) - score(a))[0];

  const rendUrl = (name: string) => {
    const h = rend[name]?.[0]?.href;
    return h ? toPath(h) : undefined;
  };
  return {
    id,
    identifier: e.identifier,
    title: text(p.Title) || fileName || e.identifier,
    fileName,
    status: normStatus(status),
    expiry: text(p[cfg.asset.expiry]) || undefined,
    markets,
    src: best?.public_link ?? rendUrl(cfg.asset.rendition) ?? rendUrl('preview'),
    transformable: !!best,
    thumb: rendUrl(cfg.asset.thumbRendition) ?? rendUrl('thumbnail') ?? best?.public_link,
    isMaster,
    offerIds: offerR.map((o) => o.id),
  };
}

const KIND: Record<string, string> = { Advertisement: 'Ad', SocialMediaMessage: 'Social post', Email: 'Email', Blog: 'Article' };

/** Split rich text into a heading and the first paragraph, for content types without a title field. */
function fromHtml(html: string) {
  const h = html.match(/<h[1-3][^>]*>([\s\S]*?)<\/h[1-3]>/i)?.[1];
  const ps = [...html.matchAll(/<p[^>]*>([\s\S]*?)<\/p>/gi)].map((m) => stripHtml(m[1])).filter(Boolean);
  return { heading: h ? stripHtml(h) : undefined, para: ps[0] };
}
const firstSentence = (t: string) => (t.match(/^[\s\S]{12,140}?[.!؟?](\s|$)/)?.[0] ?? t.slice(0, 90)).trim();

async function loadCopy(api: ChApi, cfg: SimConfig, e: ChEntity, fresh: boolean): Promise<Copy | null> {
  const id = e.id;
  const p = e.properties ?? {};
  const loc = (await rel(api, e, cfg.content.localizationRelation, fresh))[0];
  const culture = loc ? text(loc.properties?.ValueName) || text((await api.entity(loc.id)).properties?.ValueName) || undefined : undefined;

  // The content type shows up as the prefix of its fields, e.g. Advertisement_Title.
  const prefixes = Object.keys(p).filter((k) => k.includes('_') && !k.startsWith('Content.') && text(p[k]).trim()).map((k) => k.split('_')[0]);
  const prefix = prefixes.sort((a, b) => prefixes.filter((x) => x === b).length - prefixes.filter((x) => x === a).length)[0] ?? '';
  const kind = KIND[prefix] ?? (/^[0-9a-f]{4,6}$/i.test(prefix) ? 'Article' : prefix.replace(/([a-z])([A-Z])/g, '$1 $2') || 'Content');

  const bodyHtml = pick(p, cfg.content.body);
  const parsed = fromHtml(bodyHtml);
  const body = stripHtml(bodyHtml);
  const headline = stripHtml(pick(p, cfg.content.headline)) || parsed.heading || firstSentence(body);
  let sub = stripHtml(pick(p, cfg.content.sub)) || parsed.para || '';
  if (sub.startsWith(headline)) sub = sub.slice(headline.length).trim();
  if (!sub || headline.startsWith(sub)) sub = body.replace(headline, '').trim().split('\n')[0] ?? '';
  const footer = stripHtml(pick(p, ['*_Footer', '*_Hashtags']));
  if (!headline && !body) return null;

  const sample = headline + sub;
  const lang = (culture?.split('-')[0] ?? (ARABIC.test(sample) ? 'ar' : 'en')).toLowerCase();
  return {
    id,
    name: text(p['Content.Name']) || headline || e.identifier,
    kind,
    culture,
    lang,
    rtl: RTL_LANGS.has(lang) || ARABIC.test(sample),
    headline,
    sub,
    body: footer ? body + '\n' + footer : body,
  };
}

function toOffer(cfg: SimConfig, e: ChEntity): Offer | null {
  if (!cfg.offer) return null;
  const p = e.properties ?? {};
  return {
    id: e.id,
    name: pick(p, cfg.offer.name) || `Offer ${e.id}`,
    code: pick(p, cfg.offer.code) || String(e.id),
    start: pick(p, cfg.offer.start) || undefined,
    end: pick(p, cfg.offer.end) || undefined,
  };
}

function toChannel(cfg: SimConfig, e: ChEntity): Channel | null {
  if (!cfg.channel) return null;
  const p = e.properties ?? {};
  const spec: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(p)) {
    const t = text(v);
    if (t && !/PublishStatus|PreventPublish|Visualization/.test(k)) spec[k] = t;
  }
  return { id: e.id, name: pick(p, cfg.channel.name) || `Channel ${e.id}`, spec };
}

/** Logo: a URL, or an asset id whose public link or preview is used. */
export async function resolveLogo(api: ChApi, cfg: SimConfig): Promise<string | undefined> {
  const l = cfg.brand.logo;
  if (l == null || l === '') return undefined;
  if (typeof l === 'string' && !/^\d+$/.test(l)) return l;
  const id = Number(l);
  const e = await api.entity(id);
  const linkIds = await api.related(id, 'AssetToPublicLink');
  for (const li of linkIds) {
    const pl = await api.entity(li).catch(() => null);
    if (pl?.public_link && !pl.properties?.IsDisabled) return pl.public_link;
  }
  const href = e.renditions?.downloadOriginal?.[0]?.href ?? e.renditions?.preview?.[0]?.href;
  return href ? toPath(href) : undefined;
}

export { idOf };
