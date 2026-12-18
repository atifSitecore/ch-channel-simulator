import type { Format } from './types';

/**
 * Everything instance-specific lives here. In Content Hub, paste overrides into the
 * External component's Configuration JSON. Anything left out falls back to these
 * defaults, which follow the standard Content Hub and CMP schema.
 */
export interface SimConfig {
  title: string;
  /** Banner that says this is a custom component, not a standard Content Hub feature. Set to false to hide it. */
  notice?: { title: string; body: string } | false;
  campaign: {
    definition: string;
    name: string[];
    start: string[];
    end: string[];
    brief: string[];
    assetRelation: string;
    masterAssetRelation?: string;
    contentRelation: string;
  };
  asset: {
    statusRelation: string;
    approvedStatus: string;
    expiry: string;
    marketRelation?: string;
    /** Rendition used when an asset has no public link. */
    rendition: string;
    thumbRendition: string;
    /** Public-link resource to prefer (downloadOriginal transforms best). */
    publicLinkResource: string;
    /** Market tags that count as "every market" (images tagged with these show under any market). */
    globalMarkets?: string[];
  };
  content: {
    localizationRelation: string;
    /** Property names to try in order. A leading * matches any prefix, e.g. "*_Title". */
    headline: string[];
    sub: string[];
    body: string[];
  };
  offer?: {
    definition: string;
    campaignRelation: string;
    assetRelation?: string;
    name: string[];
    code: string[];
    start: string[];
    end: string[];
  } | null;
  channel?: {
    definition: string;
    campaignRelation: string;
    name: string[];
  } | null;
  brand: {
    name: string;
    color: string;
    /** Logo URL, or an asset id whose public link or preview is used. */
    logo?: string | number;
    /** Call to action by language code. */
    cta: Record<string, string>;
    /** Default landing site, and market label to site domain. */
    site?: string;
    sites?: Record<string, string>;
  };
  /**
   * Market label -> the market's languages or cultures (e.g. ["ar", "en"] or "fr"), used by the market filter.
   * A market can have several languages; the first is the default copy language. Language never limits access.
   */
  marketLanguages?: Record<string, string | string[]>;
  events?: {
    /** ntfy.sh topic that Content Hub actions post to. Leave out to turn the live feed off. */
    ntfyTopic?: string;
  };
  formats?: Format[];
  /** Hide whole format groups, e.g. ["Retail"]. */
  hideGroups?: string[];
}

export const DEFAULT_CONFIG: SimConfig = {
  title: 'Channel simulator',
  notice: {
    title: 'Custom demo component, not a standard Content Hub feature',
    body: 'Built for this demo as a Content Hub external component. It reads approved images, copy and dates through Content Hub’s APIs and public links, to show how outside channels such as social, paid media, apps and a CDP could use the same content.',
  },
  campaign: {
    definition: 'M.CMP.Campaign',
    name: ['Campaign.Name', 'CampaignName', 'Name', 'Title'],
    start: ['Campaign.StartDate', 'StartDate'],
    end: ['Campaign.EndDate', 'EndDate'],
    brief: ['BriefingMessage', 'Campaign.Description', 'Description'],
    assetRelation: 'CmpCampaignToAsset',
    masterAssetRelation: 'CmpCampaignToMasterAsset',
    contentRelation: 'CampaignToContent',
  },
  asset: {
    statusRelation: 'FinalLifeCycleStatusToAsset',
    approvedStatus: 'Approved',
    expiry: 'AssetExpirationDate',
    marketRelation: 'MarketToAsset',
    rendition: 'downloadOriginal',
    thumbRendition: 'preview',
    publicLinkResource: 'downloadOriginal',
    globalMarkets: ['Global', 'Group', 'All markets'],
  },
  content: {
    localizationRelation: 'LocalizationToContent',
    headline: ['*_Title', '*_Headline', '*_Subject'],
    sub: ['*_Introduction', '*_Summary', '*_Teaser', '*_Subtitle', '*_Description'],
    body: ['*_Content', '*_Body', '*_Text'],
  },
  offer: null,
  channel: null,
  brand: {
    name: 'Brand',
    color: '#1d5bd6',
    cta: { en: 'Learn more', ar: 'اعرف المزيد', fr: 'En savoir plus' },
  },
};

const META = ['meta', 'facebook', 'instagram'];
const DISPLAY = ['dv360', 'display', 'google ads', 'cm360'];

export const DEFAULT_FORMATS: Format[] = [
  { id: 'meta-11', group: 'Meta', name: 'Feed post 1:1', w: 1080, h: 1080, lay: 'post', channelMatch: META },
  { id: 'meta-45', group: 'Meta', name: 'Feed post 4:5', w: 1080, h: 1350, lay: 'post', channelMatch: META },
  { id: 'meta-916', group: 'Meta', name: 'Story and Reels 9:16', w: 1080, h: 1920, lay: 'tall', channelMatch: META },
  { id: 'dv-300', group: 'Display', name: 'MPU 300×250', w: 300, h: 250, lay: 'mpu', maxKB: 150, q: 75, channelMatch: DISPLAY },
  { id: 'dv-728', group: 'Display', name: 'Leaderboard 728×90', w: 728, h: 90, lay: 'strip', maxKB: 150, q: 75, channelMatch: DISPLAY },
  { id: 'dv-320', group: 'Display', name: 'Mobile banner 320×50', w: 320, h: 50, lay: 'strip', maxKB: 150, q: 75, channelMatch: DISPLAY },
  { id: 'push', group: 'Push', name: 'Rich push 2:1', w: 1038, h: 519, lay: 'wide', maxKB: 150, q: 70, channelMatch: ['clevertap', 'push', 'braze', 'cvm'] },
  { id: 'app-169', group: 'App', name: 'App home banner 16:9', w: 1080, h: 608, lay: 'wide', maxKB: 300, q: 75, channelMatch: ['app'] },
  { id: 'web-hero', group: 'Web', name: 'Website hero 21:9', w: 1920, h: 823, lay: 'hero', q: 80, channelMatch: ['web', 'site', 'cms'] },
  { id: 'pos-916', group: 'Retail', name: 'In-store screen 9:16', w: 1080, h: 1920, lay: 'tall', q: 80, channelMatch: ['pos', 'retail', 'signage', 'store'] },
];

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => !!v && typeof v === 'object' && !Array.isArray(v);

/** Deep merge. Arrays, scalars and null in `over` replace what is in `base`. */
export function mergeConfig(base: SimConfig, over: unknown): SimConfig {
  const m = (a: unknown, b: unknown): unknown => {
    if (b === undefined) return a;
    if (!isObj(a) || !isObj(b)) return b;
    const out: Obj = { ...a };
    for (const k of Object.keys(b)) out[k] = m(a[k], b[k]);
    return out;
  };
  return m(base, over ?? {}) as SimConfig;
}

export function formatsFor(cfg: SimConfig): Format[] {
  const all = cfg.formats?.length ? cfg.formats : DEFAULT_FORMATS;
  const hide = new Set((cfg.hideGroups ?? []).map((g) => g.toLowerCase()));
  return all.filter((f) => !hide.has(f.group.toLowerCase()));
}
