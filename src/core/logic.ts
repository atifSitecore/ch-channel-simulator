import type { SimConfig } from './config';
import type { Asset, Campaign, Channel, Copy, Format, Offer, Phase } from './types';

export const DAY = 86_400_000;
export const dayStart = (iso: string | number | Date) => {
  const d = new Date(iso);
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());
};

export const prettyStatus = (s: string) => s.replace(/([a-z])([A-Z])/g, '$1 $2').replace(/^./, (c) => c.toUpperCase());

export interface Window {
  start?: string;
  end?: string;
  source: 'offer' | 'campaign';
}

export function liveWindow(campaign: Campaign, offer: Offer | undefined, offerEnd?: string): Window {
  if (offer) return { start: offer.start ?? campaign.start, end: offerEnd ?? offer.end ?? campaign.end, source: 'offer' };
  return { start: campaign.start, end: campaign.end, source: 'campaign' };
}

/** What a channel would do with this creative on the simulated date. */
export function phaseOf(asset: Asset, status: string, win: Window, today: number, cfg: SimConfig): Phase {
  if (status !== cfg.asset.approvedStatus)
    return { k: 'blocked', msg: `${prettyStatus(status)} in Content Hub. Nothing is sent until it is approved.` };
  const ends = [win.end ? dayStart(win.end) : Infinity, asset.expiry ? dayStart(asset.expiry) : Infinity];
  const end = Math.min(...ends);
  if (today > end) {
    const why = ends[1] <= ends[0] ? 'Rights expired' : win.source === 'offer' ? 'Offer ended' : 'Campaign ended';
    return { k: 'withdrawn', msg: `${why} on ${fmtDay(end)}. Taken down from every channel.` };
  }
  if (win.start && today < dayStart(win.start)) return { k: 'scheduled', msg: `Scheduled. Goes live ${fmtDay(win.start)}.` };
  return { k: 'live', msg: 'Live' };
}

export function fmtDay(d: string | number, lang = 'en') {
  const loc = lang === 'ar' ? 'ar-QA' : lang === 'fr' ? 'fr-FR' : 'en-GB';
  return new Date(typeof d === 'number' ? d : dayStart(d)).toLocaleDateString(loc, { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
}

export function channelFor(f: Format, channels: Channel[]): Channel | undefined {
  const words = (f.channelMatch ?? [f.group]).map((w) => w.toLowerCase());
  return channels.find((c) => words.some((w) => c.name.toLowerCase().includes(w)));
}

export const ctaFor = (cfg: SimConfig, lang: string) => cfg.brand.cta[lang] ?? cfg.brand.cta.en ?? 'Learn more';

export function siteFor(cfg: SimConfig, asset: Asset, market?: string) {
  if (market && cfg.brand.sites?.[market]) return cfg.brand.sites[market];
  for (const m of asset.markets) if (cfg.brand.sites?.[m]) return cfg.brand.sites[m];
  return cfg.brand.site ?? 'example.com';
}

const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

export interface PayloadCtx {
  cfg: SimConfig;
  campaign: Campaign;
  asset: Asset;
  copy: Copy;
  offer?: Offer;
  win: Window;
  format: Format;
  url?: string;
  channel?: Channel;
  today: number;
  /** Market picked in the market filter, if any. */
  market?: string;
}

/** The request an integration layer would send for this creative. Account ids are placeholders. */
export function payloadFor(p: PayloadCtx) {
  const { cfg, campaign, asset, copy, offer, win, format: f, url, channel } = p;
  const market = p.market ?? asset.markets[0] ?? 'Global';
  const site = siteFor(cfg, asset, p.market);
  const link = `https://${site}/${slug(campaign.name)}`;
  const cta = ctaFor(cfg, copy.lang);
  const contenthub = {
    campaign: { id: campaign.id, name: campaign.name },
    asset: { id: asset.id, identifier: asset.identifier, title: asset.title, status: asset.status, expiry: asset.expiry ?? null, markets: asset.markets },
    copy: { id: copy.id, name: copy.name, culture: copy.culture ?? copy.lang },
    offer: offer ? { id: offer.id, code: offer.code, start: win.start, end: win.end } : null,
    delivery_channel: channel ? { id: channel.id, name: channel.name } : null,
    rendition_url: url ?? null,
  };
  const tag = `${cfg.brand.name} ${market} ${campaign.name}`;
  switch (f.group) {
    case 'Meta':
      return {
        target: 'Meta Marketing API',
        request: 'POST /v21.0/act_<AD_ACCOUNT_ID>/adcreatives',
        body: {
          name: `${tag} ${f.name}`,
          object_story_spec: {
            page_id: `<${slug(cfg.brand.name).toUpperCase()}_${slug(market).toUpperCase()}_PAGE_ID>`,
            link_data: { picture: url, link, message: copy.sub || copy.body.slice(0, 280), name: copy.headline, call_to_action: { type: 'LEARN_MORE', value: { link } } },
          },
          url_tags: `utm_source=meta&utm_campaign=${slug(campaign.name)}${offer ? '&offer=' + offer.code : ''}`,
        },
        contenthub,
      };
    case 'Display':
      return {
        target: 'Display & Video 360 API',
        request: 'POST /v4/advertisers/<ADVERTISER_ID>/creatives',
        body: {
          displayName: `${tag} ${f.w}x${f.h}`,
          entityStatus: 'ENTITY_STATUS_ACTIVE',
          creativeType: 'CREATIVE_TYPE_STANDARD',
          hostingSource: 'HOSTING_SOURCE_HOSTED',
          dimensions: { widthPixels: f.w, heightPixels: f.h },
          assets: [{ assetMediaId: '<uploaded from rendition_url>', role: 'ASSET_ROLE_MAIN' }],
          exitEvents: [{ type: 'EXIT_EVENT_TYPE_DEFAULT', url: link }],
        },
        contenthub,
      };
    case 'Push':
      return {
        target: 'Customer engagement platform (CleverTap, Braze or CVM)',
        request: 'POST /1/targets/create.json',
        body: {
          name: `${tag} rich push`,
          target_mode: 'push',
          where: { common_profile_properties: { profile_fields: [{ name: 'market', operator: 'equals', value: market }] } },
          content: { title: copy.headline, body: copy.sub, platform_specific: { android: { wzrk_bp: url, wzrk_dl: link }, ios: { 'mutable-content': 'true', ct_mediaUrl: url, wzrk_dl: link } } },
          when: 'now',
          ttl_minutes: win.end ? Math.max(1, Math.round((dayStart(win.end) + DAY - p.today) / 60000)) : undefined,
        },
        contenthub,
      };
    case 'App':
      return {
        target: 'Mobile app (pulls from the Content Hub GraphQL delivery API)',
        request: 'POST https://edge.sitecorecloud.io/api/graphql/v1 (X-GQL-Token)',
        query: `query { allM_Asset(where: { id_eq: "${asset.identifier}" }) { results { id title assetExpirationDate } } }`,
        response_shape: { banner: { image: url, headline: copy.headline, cta, deeplink: `app://${slug(campaign.name)}`, dir: copy.rtl ? 'rtl' : 'ltr', show_until: win.end ?? asset.expiry ?? null } },
        contenthub,
      };
    case 'Web':
      return { target: 'Website CMS (SitecoreAI, WordPress or any CMS) via public link', request: '<img srcset> built from one public link', html: `<img src="${url}" alt="${copy.headline.replace(/"/g, '&quot;')}">`, contenthub };
    default:
      return { target: 'Retail signage player (scheduled pull)', request: `GET /playlist/${slug(market)}`, body: { items: [{ media: url, start: win.start ?? null, end: win.end ?? null, orientation: f.h > f.w ? 'portrait' : 'landscape', duration_s: 10 }] }, contenthub };
  }
}

/** Data-layer event a CDP (Tealium, Segment, Sitecore CDP) would receive: the join keys for audiences. */
export function cdpEvent(campaign: Campaign, asset: Asset, copy: Copy, offer?: Offer, market?: string) {
  return {
    event: 'content_impression',
    content_id: `CH-${asset.id}`,
    content_identifier: asset.identifier,
    campaign: campaign.name,
    offer_code: offer?.code ?? null,
    market: market ?? asset.markets[0] ?? null,
    language: copy.lang,
    content_expiry: asset.expiry ?? null,
  };
}

/** True when an image is tagged for every market (or not tagged at all). */
export function isGlobalAsset(cfg: SimConfig, a: Asset) {
  const g = (cfg.asset.globalMarkets ?? []).map((x) => x.toLowerCase());
  return !a.markets.length || a.markets.some((m) => g.includes(m.toLowerCase()));
}

/** Distinct market tags across the campaign's images, global tags left out. */
export function marketsOf(cfg: SimConfig, assets: Asset[]) {
  const g = (cfg.asset.globalMarkets ?? []).map((x) => x.toLowerCase());
  const set = new Set<string>();
  for (const a of assets) for (const m of a.markets) if (!g.includes(m.toLowerCase())) set.add(m);
  return [...set].sort((x, y) => x.localeCompare(y));
}

/** The languages configured for a market, first one = default. Empty when none are configured. */
export function marketLangs(cfg: SimConfig, market: string): string[] {
  const v = cfg.marketLanguages?.[market];
  if (!v) return [];
  return (Array.isArray(v) ? v : [v]).map((x) => x.trim()).filter(Boolean);
}

/** Does a copy item match one of the languages or cultures configured for a market? */
export function copyFitsMarket(cfg: SimConfig, c: Copy, market: string) {
  const wants = marketLangs(cfg, market);
  if (!wants.length) return true;
  const cul = (c.culture ?? '').toLowerCase();
  const lang = c.lang.toLowerCase();
  return wants.some((want) => {
    const w = want.toLowerCase();
    return cul === w || lang === w || cul.startsWith(w + '-') || (w.includes('-') && lang === w.split('-')[0]);
  });
}

/** Rank copy for a market: the market's first language first, then its other languages. */
export function copyLangRank(cfg: SimConfig, c: Copy, market: string) {
  const wants = marketLangs(cfg, market).map((w) => w.toLowerCase().split('-')[0]);
  const i = wants.indexOf(c.lang.toLowerCase());
  return i < 0 ? wants.length : i;
}
