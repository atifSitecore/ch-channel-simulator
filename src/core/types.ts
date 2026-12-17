/** Normalised records the simulator works with, whatever the Content Hub schema looks like. */

export interface Campaign {
  id: number;
  name: string;
  start?: string;
  end?: string;
  brief?: string;
}

export interface Asset {
  id: number;
  identifier: string;
  title: string;
  fileName?: string;
  /** Lifecycle status identifier tail, e.g. "Approved", "UnderReview". */
  status: string;
  expiry?: string;
  markets: string[];
  /** Base URL for the creative image. A public link when one exists, else an in-session rendition. */
  src?: string;
  /** True when src is a public link that understands width/height/fit transforms. */
  transformable: boolean;
  thumb?: string;
  isMaster?: boolean;
  offerIds: number[];
}

export interface Copy {
  id: number;
  name: string;
  /** Content type, e.g. Ad, Email, Social post. */
  kind: string;
  culture?: string;
  lang: string;
  rtl: boolean;
  headline: string;
  sub: string;
  body: string;
}

export interface Offer {
  id: number;
  name: string;
  code: string;
  start?: string;
  end?: string;
}

export interface Channel {
  id: number;
  name: string;
  spec: Record<string, unknown>;
}

export interface CampaignData {
  campaign: Campaign;
  assets: Asset[];
  copy: Copy[];
  offers: Offer[];
  channels: Channel[];
  loadedAt: string;
}

export type LayoutKind = 'post' | 'tall' | 'mpu' | 'wide' | 'hero' | 'strip';

export interface Format {
  id: string;
  group: string;
  name: string;
  w: number;
  h: number;
  lay: LayoutKind;
  maxKB?: number;
  q?: number;
  /** Words that match a Delivery Channel record name, e.g. ["meta", "facebook"]. */
  channelMatch?: string[];
}

export type PhaseKind = 'live' | 'blocked' | 'scheduled' | 'withdrawn';
export interface Phase {
  k: PhaseKind;
  msg: string;
}
