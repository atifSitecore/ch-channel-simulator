import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { ChApi } from '../core/api';
import { formatsFor, type SimConfig } from '../core/config';
import { parseActionBody, subscribeHubSaves, subscribeNtfy, type ChEvent } from '../core/events';
import { listCampaigns, loadCampaign, resolveLogo } from '../core/loader';
import { cdpEvent, channelFor, copyFitsMarket, copyLangRank, ctaFor, DAY, dayStart, fmtDay, isGlobalAsset, liveWindow, marketLangs, marketsOf, payloadFor, phaseOf, prettyStatus, siteFor } from '../core/logic';
import { drawCreative, loadImage, renditionUrl } from '../core/render';
import type { Asset, Campaign, CampaignData, Format, Phase, PhaseKind } from '../core/types';
import { Creative, displaySize, type Measure } from './Creative';
import { Timeline, type Lane } from './Timeline';

export interface AppProps {
  cfg: SimConfig;
  api: ChApi;
  /** Entity the component sits on (a campaign or an asset page), if any. */
  entityId?: number;
  height?: string;
}

interface LogItem {
  id: number;
  origin: 'live' | 'replay' | 'hub' | 'out';
  title: string;
  desc?: string;
  json?: unknown;
  at: Date;
}

const ORIGIN_LABEL = { live: 'Live', replay: 'Simulated', hub: 'Content Hub', out: 'Outbound' } as const;
const STATUS_ICON: Record<PhaseKind, string> = { live: '●', scheduled: '◷', blocked: '⊘', withdrawn: '⤓' };
const STATUS_WORD: Record<PhaseKind, string> = { live: 'Live', scheduled: 'Scheduled', blocked: 'Not approved', withdrawn: 'Withdrawn' };

function boxFor(f: Format, present: boolean) {
  const k = present ? 1.35 : 1;
  const r = f.w / f.h;
  if (f.lay === 'strip') return { w: Math.min(f.w, 560) * k, h: 90 * k };
  if (f.lay === 'post') return { w: 280 * k, h: 360 * k };
  if (f.lay === 'tall') return { w: 190 * k, h: 340 * k };
  if (f.lay === 'mpu') return { w: 300 * k, h: 250 * k };
  if (r > 2) return { w: 520 * k, h: 230 * k };
  return { w: 380 * k, h: 240 * k };
}

const groupKey = (f: Format) => f.group;
let logSeq = 1;

export function App({ cfg, api, entityId, height }: AppProps) {
  const formats = useMemo(() => formatsFor(cfg), [cfg]);
  const groups = useMemo(() => [...new Set(formats.map(groupKey))], [formats]);

  const [campaigns, setCampaigns] = useState<Campaign[] | null>(null);
  const [campaignId, setCampaignId] = useState<number | undefined>();
  const [data, setData] = useState<CampaignData | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [logo, setLogo] = useState<string | undefined>();

  const [assetId, setAssetId] = useState<number | undefined>();
  const [copyId, setCopyId] = useState<number | undefined>();
  const [offerId, setOfferId] = useState<number | undefined>();
  const [edits, setEdits] = useState<{ headline?: string; sub?: string; cta?: string }>({});
  const [group, setGroup] = useState<string>('All');
  const [market, setMarket] = useState<string>('All');
  const [day, setDay] = useState<number>(dayStart(Date.now()));
  const [statusOv, setStatusOv] = useState<Record<number, string>>({});
  const [endOv, setEndOv] = useState<Record<string, string>>({});
  const [log, setLog] = useState<LogItem[]>([]);
  const [tab, setTab] = useState<'record' | 'events'>('record');
  const [present, setPresent] = useState(false);
  const [drawer, setDrawer] = useState(() => typeof window === 'undefined' || window.innerWidth > 1100);
  const [feed, setFeed] = useState<'off' | 'live' | 'offline'>(cfg.events?.ntfyTopic ? 'offline' : 'off');
  const [measures, setMeasures] = useState<Record<string, Measure>>({});
  const [changed, setChanged] = useState(0);
  const [dialog, setDialog] = useState<{ title: string; note: string; json: unknown } | null>(null);
  const dlgRef = useRef<HTMLDialogElement>(null);

  const push = useCallback((i: Omit<LogItem, 'id' | 'at'> & { at?: Date }) => {
    setLog((l) => [{ id: logSeq++, at: i.at ?? new Date(), ...i }, ...l].slice(0, 80));
  }, []);

  /* ---------- load campaigns ---------- */
  useEffect(() => {
    let dead = false;
    listCampaigns(api, cfg)
      .then(async (list) => {
        if (dead) return;
        setCampaigns(list);
        // Start on the campaign this page is about, the last one used, or the newest.
        let start: number | undefined;
        if (entityId) {
          if (list.some((c) => c.id === entityId)) start = entityId;
          else {
            const owners = await api.related(entityId, cfg.campaign.assetRelation);
            start = owners.find((o) => list.some((c) => c.id === o));
            if (start) setAssetId(entityId);
          }
        }
        const saved = Number(localStorage.getItem('ccs.campaign'));
        start ??= list.some((c) => c.id === saved) ? saved : list[0]?.id;
        setCampaignId(start);
      })
      .catch((e) => !dead && setError(String(e.message ?? e)));
    resolveLogo(api, cfg).then((l) => !dead && setLogo(l)).catch(() => undefined);
    return () => {
      dead = true;
    };
  }, [api, cfg, entityId]);

  /* ---------- load one campaign ---------- */
  const load = useCallback(
    async (id: number, fresh = false) => {
      setLoading(true);
      setError(null);
      try {
        const d = await loadCampaign(api, cfg, id, fresh);
        setData(d);
        return d;
      } catch (e: any) {
        setError(String(e?.message ?? e));
        return null;
      } finally {
        setLoading(false);
      }
    },
    [api, cfg],
  );

  useEffect(() => {
    if (!campaignId) return;
    localStorage.setItem('ccs.campaign', String(campaignId));
    setStatusOv({});
    setEndOv({});
    setMeasures({});
    setMarket('All');
    load(campaignId).then((d) => {
      if (!d) return;
      setAssetId((cur) => (cur && d.assets.some((a) => a.id === cur) ? cur : (d.assets.find((a) => a.isMaster && a.src) ?? d.assets.find((a) => a.src))?.id));
      setCopyId((d.copy.find((c) => c.kind === 'Ad' && c.lang === 'en') ?? d.copy.find((c) => c.lang === 'en') ?? d.copy[0])?.id);
      setOfferId(d.offers[0]?.id);
      // Open on a date when the creatives are live: today if it falls in the live window, else a few days in.
      const w = liveWindow(d.campaign, d.offers[0]);
      const start = w.start ? dayStart(w.start) : dayStart(Date.now());
      const end = w.end ? dayStart(w.end) : start + 30 * DAY;
      const now = dayStart(Date.now());
      setDay(now >= start && now <= end ? now : Math.max(start, Math.min(start + 4 * DAY, end)));
      push({ origin: 'hub', title: `Loaded ${d.campaign.name}`, desc: `${d.assets.length} images, ${d.copy.length} copy items, ${d.offers.length} offers read from Content Hub.` });
    });
  }, [campaignId, load, push]);

  /* ---------- derived ---------- */
  const markets = useMemo(() => (data ? marketsOf(cfg, data.assets) : []), [cfg, data]);
  const mk = market !== 'All' && markets.includes(market) ? market : undefined;
  const shownAssets = data ? (mk ? data.assets.filter((a) => a.markets.includes(mk) || isGlobalAsset(cfg, a)) : data.assets) : [];
  const fitCopy = data && mk ? data.copy.filter((c) => copyFitsMarket(cfg, c, mk)) : data?.copy ?? [];
  const shownCopy = fitCopy.length ? fitCopy : data?.copy ?? [];
  const mkLangs = mk ? marketLangs(cfg, mk) : [];
  const mkLang = mkLangs.length ? listNames(mkLangs.map(langName)) : undefined;
  const pickMarket = (m: string) => {
    setMarket(m);
    if (!data) return;
    const approved = (a: { id: number; status: string }) => (statusOv[a.id] ?? a.status) === cfg.asset.approvedStatus;
    if (m === 'All') {
      setAssetId((data.assets.find((a) => a.isMaster && a.src) ?? data.assets.find((a) => a.src))?.id);
      setCopyId((data.copy.find((c) => c.kind === 'Ad' && c.lang === 'en') ?? data.copy[0])?.id);
    } else {
      const own = data.assets.filter((a) => a.markets.includes(m) && a.src);
      const glob = data.assets.filter((a) => isGlobalAsset(cfg, a) && a.src);
      setAssetId((own.find(approved) ?? own[0] ?? glob.find((a) => a.isMaster) ?? glob[0])?.id);
      const fits = data.copy.filter((c) => copyFitsMarket(cfg, c, m)).sort((x, y) => copyLangRank(cfg, x, m) - copyLangRank(cfg, y, m));
      const pool = fits.length ? fits : data.copy;
      setCopyId((pool.find((c) => c.kind === 'Ad') ?? pool[0])?.id);
    }
    setEdits({});
  };
  const asset = data?.assets.find((a) => a.id === assetId);
  const baseCopy = data?.copy.find((c) => c.id === copyId);
  const offer = data?.offers.find((o) => o.id === offerId);
  const status = asset ? statusOv[asset.id] ?? asset.status : 'Unknown';
  const win = data ? liveWindow({ ...data.campaign, end: endOv.campaign ?? data.campaign.end }, offer, offer ? endOv[offer.id] : undefined) : undefined;
  const phase: Phase = asset && win ? phaseOf(asset, status, win, day, cfg) : { k: 'blocked', msg: 'Pick an image' };
  const copy = baseCopy && {
    ...baseCopy,
    headline: edits.headline ?? baseCopy.headline,
    sub: edits.sub ?? baseCopy.sub,
  };
  const cta = edits.cta ?? (copy ? ctaFor(cfg, copy.lang) : 'Learn more');
  const pill = offer && win?.end ? `${offer.code} · ${fmtDay(win.start ?? win.end, copy?.lang)} – ${fmtDay(win.end, copy?.lang)}` : undefined;

  useEffect(() => setEdits({}), [copyId]);
  useEffect(() => setMeasures({}), [assetId, copyId, offerId, edits]);

  /* ---------- timeline range ---------- */
  const range = useMemo(() => {
    if (!data) return { from: day - 14 * DAY, to: day + 30 * DAY };
    const pts = [data.campaign.start, data.campaign.end, offer?.start, offer?.end, asset?.expiry, endOv.campaign].filter(Boolean).map((d) => dayStart(d!));
    if (!pts.length) pts.push(dayStart(Date.now()));
    return { from: Math.min(...pts) - 10 * DAY, to: Math.max(...pts) + 14 * DAY };
  }, [data, offer, asset, endOv.campaign]);
  const lanes: Lane[] = data
    ? [
        { key: 'c', label: 'Campaign', cls: 'camp', start: data.campaign.start, end: endOv.campaign ?? data.campaign.end },
        ...(offer ? [{ key: 'o', label: `Offer ${offer.code}`, cls: 'offer' as const, start: offer.start, end: endOv[offer.id] ?? offer.end }] : []),
        ...(asset?.expiry ? [{ key: 'r', label: 'Image rights', cls: 'rights' as const, start: undefined, end: asset.expiry }] : []),
      ]
    : [];

  /* ---------- phase changes on the timeline become outbound events ---------- */
  const prevPhase = useRef<string>('');
  useEffect(() => {
    const key = `${assetId}:${copyId}:${offerId}`;
    const prev = prevPhase.current;
    prevPhase.current = `${key}|${phase.k}`;
    if (!prev || !prev.startsWith(key + '|')) return;
    const was = prev.split('|')[1];
    if (was === phase.k) return;
    const n = formats.length;
    if (phase.k === 'withdrawn') push({ origin: 'out', title: `Takedown sent for ${n} creatives`, desc: phase.msg, json: { event: 'content.takedown', asset_id: assetId, offer: offer?.code, reason: phase.msg, formats: formats.map((f) => f.id) } });
    else if (phase.k === 'live') push({ origin: 'out', title: `Go-live sent for ${n} creatives`, desc: `${asset?.title} is approved and inside its window.` });
    else if (phase.k === 'scheduled' && was === 'withdrawn') push({ origin: 'out', title: 'Creatives rescheduled', desc: phase.msg });
    setChanged((c) => c + 1);
  }, [phase.k, assetId, copyId, offerId, formats, push, phase.msg, asset?.title, offer?.code]);

  /* ---------- Content Hub events ---------- */
  const dataRef = useRef(data);
  dataRef.current = data;

  const applyEvent = useCallback(
    async (ev: ChEvent) => {
      const d = dataRef.current;
      const origin = ev.origin;
      if (ev.kind === 'status') {
        let st = ev.status;
        if (!st && ev.statusId) st = (await api.entity(ev.statusId).catch(() => null))?.identifier.split('.').pop();
        if (st) st = st.replace(/\s+/g, '');
        st ??= 'Unknown';
        const tracked = d?.assets.find((a) => a.id === ev.targetId);
        if (tracked) {
          setStatusOv((o) => ({ ...o, [tracked.id]: st! }));
          setAssetId(tracked.id);
          setChanged((c) => c + 1);
        }
        push({
          origin,
          title: `${prettyStatus(st)}: ${tracked?.title ?? ev.title ?? `asset ${ev.targetId}`}`,
          desc: tracked
            ? st === cfg.asset.approvedStatus
              ? `The integration layer rebuilt ${formats.length} creatives and queued them for every channel.`
              : `The integration layer withdrew this image from every channel.`
            : 'Not part of this campaign. Logged only.',
          json: ev.raw,
        });
        return;
      }
      if (ev.kind === 'dates' && ev.end) {
        const isOffer = d?.offers.some((o) => o.id === ev.targetId);
        const isCampaign = d?.campaign.id === ev.targetId;
        if (isOffer) setEndOv((o) => ({ ...o, [ev.targetId]: ev.end! }));
        if (isCampaign) setEndOv((o) => ({ ...o, campaign: ev.end! }));
        push({
          origin,
          title: `End date changed: ${ev.title ?? ev.targetId}`,
          desc: isOffer || isCampaign ? `New end ${fmtDay(ev.end)}. Channel schedules updated.` : 'Not part of this campaign. Logged only.',
          json: ev.raw,
        });
        if (isOffer || isCampaign) setChanged((c) => c + 1);
        return;
      }
      push({ origin, title: 'Content Hub event', json: ev.raw });
    },
    [api, cfg.asset.approvedStatus, formats.length, push],
  );

  useEffect(() => {
    const topic = cfg.events?.ntfyTopic;
    if (!topic) return;
    return subscribeNtfy(topic, (body) => applyEvent(parseActionBody(body, 'live', cfg)), setFeed);
  }, [cfg, applyEvent]);

  // Saves made in Content Hub in this browser refresh the board without a reload.
  useEffect(() => {
    let t: ReturnType<typeof setTimeout> | undefined;
    const off = subscribeHubSaves((id) => {
      const d = dataRef.current;
      if (!d) return;
      const ours = d.campaign.id === id || d.assets.some((a) => a.id === id) || d.copy.some((c) => c.id === id) || d.offers.some((o) => o.id === id);
      if (!ours) return;
      clearTimeout(t);
      t = setTimeout(async () => {
        api.clear();
        await load(d.campaign.id, true);
        setStatusOv({});
        push({ origin: 'hub', title: 'Saved in Content Hub', desc: `Entity ${id} changed. The board was refreshed from Content Hub.` });
        setChanged((c) => c + 1);
      }, 800);
    });
    return () => {
      off();
      clearTimeout(t);
    };
  }, [api, load, push]);

  /* ---------- simulate ---------- */
  const simulateApprove = () =>
    asset &&
    applyEvent({ kind: 'status', origin: 'replay', targetId: asset.id, status: cfg.asset.approvedStatus, raw: { context: { event: 'asset.status_changed', title: asset.title }, saveEntityMessage: { TargetId: asset.id, TargetIdentifier: asset.identifier, TargetDefinition: 'M.Asset', EventType: 'EntityUpdated', ChangeSet: { RelationChanges: [{ Relation: cfg.asset.statusRelation, NewValues: ['<Approved status id>'] }] } } }, at: new Date() });
  const simulateEnd = () => {
    if (!data) return;
    const end = new Date(day - DAY).toISOString().slice(0, 10) + 'T23:59:59Z';
    const targetId = offer?.id ?? data.campaign.id;
    applyEvent({ kind: 'dates', origin: 'replay', targetId, title: offer ? `${offer.name} (${offer.code})` : data.campaign.name, end, raw: { context: { event: 'offer.changed', end }, saveEntityMessage: { TargetId: targetId, EventType: 'EntityUpdated', ChangeSet: { PropertyChanges: [{ Property: 'EndDate', NewValue: end }] } } }, at: new Date() });
  };
  const reset = () => {
    setStatusOv({});
    setEndOv({});
    setLog([]);
    setEdits({});
  };

  /* ---------- actions ---------- */
  const showPayload = (f: Format) => {
    if (!data || !asset || !copy || !win) return;
    const p = payloadFor({ cfg, campaign: data.campaign, asset, copy, offer, win, format: f, url: renditionUrl(asset, f), channel: channelFor(f, data.channels), today: day, market: mk });
    setDialog({ title: `${p.target}: ${f.name}`, note: 'What an integration layer would send for this creative. Account ids are placeholders. Everything under "contenthub" comes from the Content Hub records.', json: p });
    push({ origin: 'out', title: `Prepared ${p.target} request`, desc: f.name, json: p });
  };
  const showSpec = (f: Format) => {
    const ch = data && channelFor(f, data.channels);
    setDialog({ title: ch ? `Delivery channel: ${ch.name}` : `${f.group} format`, note: ch ? 'Read from the delivery channel record in Content Hub.' : 'Built-in format preset. Add delivery channel records to read specs from Content Hub.', json: ch ? { record: ch.id, ...ch.spec, format: f } : f });
  };
  const download = async (f: Format) => {
    if (!asset || !copy) return;
    const url = renditionUrl(asset, f);
    const [img, lg] = await Promise.all([url ? loadImage(url).catch(() => undefined) : undefined, logo ? loadImage(logo).catch(() => undefined) : undefined]);
    const cv = document.createElement('canvas');
    drawCreative(cv, { format: f, image: img, logo: lg, brandName: cfg.brand.name, brandColor: cfg.brand.color, headline: copy.headline, sub: copy.sub, cta, pill, rtl: copy.rtl }, 1);
    try {
      const a = document.createElement('a');
      a.download = `${data?.campaign.name ?? 'creative'}_${asset.markets[0] ?? 'global'}_${f.id}_${f.w}x${f.h}.png`.replace(/[^\w.-]+/g, '_');
      a.href = cv.toDataURL('image/png');
      a.click();
      push({ origin: 'out', title: `Exported ${f.name}`, desc: `${f.w}×${f.h} PNG built in the browser from the Content Hub image.` });
    } catch {
      setDialog({ title: 'Export blocked by the browser', note: 'This image has no public link, and the browser will not export a canvas drawn from it. Create a public link on the asset in Content Hub, then refresh.', json: { asset: asset.id } });
    }
  };

  useEffect(() => {
    const d = dlgRef.current;
    if (!d) return;
    if (dialog && !d.open) d.showModal();
    if (!dialog && d.open) d.close();
  }, [dialog]);

  /* ---------- render ---------- */
  const shown = formats.filter((f) => group === 'All' || f.group === group);
  const byGroup = groups.filter((g) => shown.some((f) => f.group === g));
  const approvedCount = data?.assets.filter((a) => (statusOv[a.id] ?? a.status) === cfg.asset.approvedStatus).length ?? 0;

  return (
    <div className={`ccs${present ? ' present' : ''}${drawer ? '' : ' no-drawer'}`} style={{ ['--ccs-brand' as string]: cfg.brand.color, ['--ccs-height' as string]: height }}>
      {cfg.notice && (
        <div className="ccs-notice" role="note">
          <svg viewBox="0 0 20 20" width="18" height="18" aria-hidden="true">
            <path d="M7 2h6v2h-1v3.2l4.6 8A2 2 0 0 1 14.9 18H5.1a2 2 0 0 1-1.7-2.8L8 7.2V4H7V2Zm3 2v3.7L7.6 12h4.8L10 7.7V4Z" fill="currentColor" />
          </svg>
          <p>
            <b>{cfg.notice.title}.</b> <span>{cfg.notice.body}</span>
          </p>
        </div>
      )}
      <div className="ccs-top">
        <div className="ccs-camp">
          <label htmlFor="ccs-campaign">Campaign</label>
          <select id="ccs-campaign" className="ccs-select" value={campaignId ?? ''} onChange={(e) => setCampaignId(Number(e.target.value))} disabled={!campaigns?.length}>
            {!campaigns && <option>Loading campaigns…</option>}
            {campaigns?.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
                {c.start ? ` (${fmtDay(c.start)})` : ''}
              </option>
            ))}
          </select>
        </div>
        {data ? (
          <Timeline from={range.from} to={range.to} day={day} lanes={lanes} onChange={setDay} hint="Drag to change the simulated date" />
        ) : (
          <div className="ccs-skel" style={{ height: 56 }} />
        )}
        <div className="ccs-actions">
          <button className="ccs-btn" aria-pressed={present} onClick={() => setPresent((p) => !p)}>
            {present ? 'Exit presenting' : 'Present'}
          </button>
          {!present && (
            <button className="ccs-btn" aria-pressed={drawer} onClick={() => setDrawer((d) => !d)}>
              Delivery panel
            </button>
          )}
          <button
            className="ccs-btn"
            disabled={!campaignId || loading}
            onClick={() => {
              if (!campaignId) return;
              api.clear();
              setStatusOv({});
              load(campaignId, true);
            }}
          >
            {loading ? 'Refreshing…' : 'Refresh'}
          </button>
        </div>
      </div>

      <div className="ccs-main">
        {/* ---------- source rail ---------- */}
        <aside className="ccs-rail" aria-label="Source content">
          {data?.campaign.brief && (
            <div className="ccs-sec">
              <h2>Brief</h2>
              <p className="ccs-note">{data.campaign.brief.slice(0, 260)}{data.campaign.brief.length > 260 ? '…' : ''}</p>
            </div>
          )}
          {markets.length > 0 && (
            <div className="ccs-sec">
              <h2>
                Market <small>{mk ? `${shownAssets.length} images, ${shownCopy.length} copy` : `${markets.length} markets`}</small>
              </h2>
              <div className="ccs-chips" role="group" aria-label="Filter by market">
                {['All', ...markets].map((m) => (
                  <button key={m} className="ccs-chip" aria-pressed={(mk ?? 'All') === m} onClick={() => pickMarket(m)}>
                    {m === 'All' ? 'All markets' : m}
                  </button>
                ))}
              </div>
              {mk && (
                <p className="ccs-note" style={{ marginTop: 8 }}>
                  Showing {mk} images plus images for every market
                  {mkLang ? (fitCopy.length ? `, and ${mkLang} copy.` : `. No ${mkLang} copy yet, so all copy is shown.`) : '.'}
                </p>
              )}
            </div>
          )}
          <div className="ccs-sec">
            <h2>
              Image <small>{data ? `${approvedCount} of ${data.assets.length} approved` : ''}</small>
            </h2>
            {!data && <div className="ccs-thumbs">{[0, 1, 2, 3].map((i) => <div key={i} className="ccs-skel" style={{ aspectRatio: '4/3.6' }} />)}</div>}
            {data && !data.assets.length && <p className="ccs-note">This campaign has no images yet. Link assets to it in Content Hub, then refresh.</p>}
            <div className="ccs-thumbs">
              {shownAssets.map((a) => (
                <AssetThumb key={a.id} a={a} status={statusOv[a.id] ?? a.status} approved={cfg.asset.approvedStatus} selected={a.id === assetId} onPick={() => setAssetId(a.id)} />
              ))}
            </div>
          </div>
          <div className="ccs-sec">
            <h2>
              Copy <small>{data ? (mk && fitCopy.length ? `${shownCopy.length} of ${data.copy.length}` : `${data.copy.length} items`) : ''}</small>
            </h2>
            {data && !data.copy.length && <p className="ccs-note">No copy is linked to this campaign. The creatives use the image title until you link content items.</p>}
            <div className="ccs-copylist">
              {shownCopy.map((c) => (
                <button key={c.id} className="ccs-copy" dir={c.rtl ? 'rtl' : 'ltr'} aria-pressed={c.id === copyId} onClick={() => setCopyId(c.id)}>
                  <span className="ccs-tags" dir="ltr">
                    <span className="ccs-tag">{c.kind}</span>
                    <span className="ccs-tag">{c.culture ?? c.lang}</span>
                    {c.rtl && <span className="ccs-tag">Right to left</span>}
                  </span>
                  <span className="h">{c.headline || c.name}</span>
                  {c.sub && <span className="s">{c.sub}</span>}
                </button>
              ))}
            </div>
            {copy && (
              <details style={{ marginTop: 10 }}>
                <summary>Try different words</summary>
                <p className="ccs-note" style={{ marginTop: 6 }}>Changes show on the board only. Nothing is saved to Content Hub.</p>
                <div className="ccs-field">
                  <label htmlFor="ccs-h">Headline</label>
                  <input id="ccs-h" dir={copy.rtl ? 'rtl' : 'ltr'} value={copy.headline} onChange={(e) => setEdits((x) => ({ ...x, headline: e.target.value }))} />
                </div>
                <div className="ccs-field">
                  <label htmlFor="ccs-s">Supporting line</label>
                  <textarea id="ccs-s" dir={copy.rtl ? 'rtl' : 'ltr'} value={copy.sub} onChange={(e) => setEdits((x) => ({ ...x, sub: e.target.value }))} />
                </div>
                <div className="ccs-field">
                  <label htmlFor="ccs-c">Button</label>
                  <input id="ccs-c" dir={copy.rtl ? 'rtl' : 'ltr'} value={cta} onChange={(e) => setEdits((x) => ({ ...x, cta: e.target.value }))} />
                </div>
                {Object.keys(edits).length > 0 && (
                  <button className="ccs-btn small" style={{ marginTop: 8 }} onClick={() => setEdits({})}>
                    Use the Content Hub copy
                  </button>
                )}
              </details>
            )}
          </div>
          {cfg.offer && (
            <div className="ccs-sec">
              <h2>Offer</h2>
              {data && !data.offers.length ? (
                <p className="ccs-note">No offer is linked. The campaign dates set the live window.</p>
              ) : (
                <select className="ccs-select" value={offerId ?? ''} onChange={(e) => setOfferId(Number(e.target.value) || undefined)} aria-label="Offer">
                  {data?.offers.map((o) => (
                    <option key={o.id} value={o.id}>
                      {o.code}: {o.name}
                    </option>
                  ))}
                  <option value="">No offer (use campaign dates)</option>
                </select>
              )}
            </div>
          )}
        </aside>

        {/* ---------- board ---------- */}
        <main className="ccs-board" aria-label="Channel board">
          <div className="ccs-filter" role="toolbar" aria-label="Channel filter">
            {['All', ...groups].map((g) => (
              <button key={g} className="ccs-chip" aria-pressed={group === g} onClick={() => setGroup(g)}>
                {g}
              </button>
            ))}
            {asset && (
              <span className="ccs-summary">
                <span className={`ccs-st ${phase.k}`}>
                  {STATUS_ICON[phase.k]} {STATUS_WORD[phase.k]}
                </span>
                <span>
                  <b>{shown.length}</b> creatives from <b>1</b> image, no manual crops
                </span>
              </span>
            )}
          </div>

          {error && (
            <div className="ccs-empty" role="alert">
              <h3>Content Hub did not answer</h3>
              <p>{error}</p>
              <p>Check that you are signed in and can open campaigns, then try again.</p>
              <button className="ccs-btn primary" onClick={() => campaignId && load(campaignId, true)}>
                Try again
              </button>
            </div>
          )}
          {!error && campaigns && !campaigns.length && (
            <div className="ccs-empty">
              <h3>No campaigns to show</h3>
              <p>
                You can't see any <code>{cfg.campaign.definition}</code> records. Ask an admin for access, or set the campaign definition in this component's configuration.
              </p>
            </div>
          )}
          {!error && data && !asset && data.assets.length > 0 && (
            <div className="ccs-empty">
              <h3>Pick an image to start</h3>
              <p>Choose an image on the left. Every channel format is built from it.</p>
            </div>
          )}

          {asset &&
            copy &&
            byGroup.map((g) => {
              const fs = shown.filter((f) => f.group === g);
              const ch = data && channelFor(fs[0], data.channels);
              return (
                <section className="ccs-group" key={g} aria-label={g}>
                  <h3>
                    {g} {ch && <small>delivery channel “{ch.name}”</small>}
                  </h3>
                  <div className="ccs-row">
                    {fs.map((f) => (
                      <Proof
                        key={f.id + ':' + changed}
                        f={f}
                        present={present}
                        changed={changed > 0}
                        asset={asset}
                        logo={logo}
                        cfg={cfg}
                        copy={copy}
                        cta={cta}
                        pill={pill}
                        phase={phase}
                        site={siteFor(cfg, asset, mk)}
                        measure={measures[f.id]}
                        onMeasured={(m) => setMeasures((x) => ({ ...x, [f.id]: m }))}
                        onPayload={() => showPayload(f)}
                        onDownload={() => download(f)}
                        onSpec={() => showSpec(f)}
                      />
                    ))}
                  </div>
                </section>
              );
            })}
        </main>

        {/* ---------- delivery drawer ---------- */}
        <aside className="ccs-drawer" aria-label="Delivery">
          <div className="ccs-tabs" role="tablist">
            <button role="tab" aria-selected={tab === 'record'} onClick={() => setTab('record')}>
              Record
            </button>
            <button role="tab" aria-selected={tab === 'events'} onClick={() => setTab('events')}>
              Events{log.length > 0 && <span className="count">{log.length}</span>}
            </button>
          </div>
          {tab === 'record' ? (
            <div className="ccs-panel" role="tabpanel">
              {asset && data ? (
                <>
                  <dl className="ccs-kv">
                    <dt>Image</dt>
                    <dd>
                      <b>{asset.title}</b> <code>{asset.id}</code>
                    </dd>
                    <dt>Status</dt>
                    <dd>
                      {prettyStatus(status)}
                      {statusOv[asset.id] && <span className="ccs-note"> (simulated)</span>}
                    </dd>
                    <dt>Markets</dt>
                    <dd>{asset.markets.join(', ') || 'Not tagged'}</dd>
                    <dt>Rights end</dt>
                    <dd>{asset.expiry ? fmtDay(asset.expiry) : 'No expiry set'}</dd>
                    <dt>Live window</dt>
                    <dd>
                      {win?.start ? fmtDay(win.start) : 'Open'} to {win?.end ? fmtDay(win.end) : 'open'} <span className="ccs-note">from the {win?.source}</span>
                    </dd>
                    <dt>Copy</dt>
                    <dd>
                      {copy?.name} <code>{copy?.id}</code>
                    </dd>
                    <dt>Image source</dt>
                    <dd>{asset.transformable ? 'Public link. The Content Hub CDN crops each size.' : 'Rendition. Cropped in the browser (no public link on this asset).'}</dd>
                    <dt>On this date</dt>
                    <dd>
                      <span className={`ccs-st ${phase.k}`}>
                        {STATUS_ICON[phase.k]} {phase.msg}
                      </span>
                    </dd>
                  </dl>
                  {copy && (
                    <details>
                      <summary>Join keys for the CDP and CVM</summary>
                      <pre>{JSON.stringify(cdpEvent(data.campaign, asset, copy, offer, mk), null, 2)}</pre>
                    </details>
                  )}
                </>
              ) : (
                <p className="ccs-note">Pick an image to see its Content Hub record.</p>
              )}
            </div>
          ) : (
            <div className="ccs-panel" role="tabpanel">
              <div className="ccs-feed">
                <span className={`ccs-dot ${feed}`} />
                {feed === 'live' ? 'Listening for Content Hub changes' : feed === 'offline' ? 'Live feed unreachable. Simulations still work.' : 'Live feed off. Saves in this browser still refresh the board.'}
              </div>
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                <button className="ccs-btn small" onClick={simulateApprove} disabled={!asset || status === cfg.asset.approvedStatus}>
                  Simulate approval
                </button>
                <button className="ccs-btn small" onClick={simulateEnd} disabled={!data}>
                  Simulate {offer ? 'offer' : 'campaign'} ending
                </button>
                <button className="ccs-btn small" onClick={reset}>
                  Reset
                </button>
              </div>
              {!log.length && <p className="ccs-note">Approve an asset or change an end date in Content Hub and it shows up here.</p>}
              {log.map((e) => (
                <div className="ccs-ev" key={e.id}>
                  <div className="t">
                    <span className={`ccs-src ${e.origin}`}>{ORIGIN_LABEL[e.origin]}</span>
                    <b>{e.title}</b>
                    <span className="w">{e.at.toLocaleTimeString()}</span>
                  </div>
                  {e.desc && <div className="d">{e.desc}</div>}
                  {e.json != null && (
                    <details>
                      <summary>Message</summary>
                      <pre>{JSON.stringify(e.json, null, 2)}</pre>
                    </details>
                  )}
                </div>
              ))}
            </div>
          )}
        </aside>
      </div>

      <dialog ref={dlgRef} className="ccs-dlg" onClose={() => setDialog(null)}>
        {dialog && (
          <>
            <header>
              <b>{dialog.title}</b>
              <button className="ccs-btn small" onClick={() => navigator.clipboard?.writeText(JSON.stringify(dialog.json, null, 2))}>
                Copy JSON
              </button>
              <button className="ccs-btn small" onClick={() => setDialog(null)}>
                Close
              </button>
            </header>
            <div className="bd">
              <p className="ccs-note">{dialog.note}</p>
              <pre>{JSON.stringify(dialog.json, null, 2)}</pre>
            </div>
          </>
        )}
      </dialog>
    </div>
  );
}

function AssetThumb({ a, status, approved, selected, onPick }: { a: Asset; status: string; approved: string; selected: boolean; onPick: () => void }) {
  const ok = status === approved;
  return (
    <button className="ccs-thumb" aria-pressed={selected} onClick={onPick} disabled={!a.src} title={a.title}>
      {a.thumb ? <img src={a.thumb} alt="" loading="lazy" /> : <div className="ccs-skel" style={{ aspectRatio: '4/3' }} />}
      <span className="meta">
        <span className="t">{a.title}</span>
        <span className="ccs-tags">
          {a.isMaster && <span className="ccs-tag master">Master</span>}
          <span className={`ccs-tag ${ok ? 'ok' : 'bad'}`}>{ok ? '✓ ' : '⊘ '}{prettyStatus(status)}</span>
          {a.markets.slice(0, 2).map((m) => (
            <span className="ccs-tag" key={m}>
              {m}
            </span>
          ))}
        </span>
      </span>
    </button>
  );
}

interface ProofProps {
  f: Format;
  present: boolean;
  changed: boolean;
  asset: Asset;
  logo?: string;
  cfg: SimConfig;
  copy: { headline: string; sub: string; body: string; rtl: boolean; lang: string };
  cta: string;
  pill?: string;
  phase: Phase;
  site: string;
  measure?: Measure;
  onMeasured: (m: Measure) => void;
  onPayload: () => void;
  onDownload: () => void;
  onSpec: () => void;
}

function Proof(p: ProofProps) {
  const box = boxFor(p.f, p.present);
  const creative = (
    <Creative
      format={p.f}
      asset={p.asset}
      logo={p.logo}
      brandName={p.cfg.brand.name}
      brandColor={p.cfg.brand.color}
      headline={p.copy.headline}
      sub={p.copy.sub}
      cta={p.cta}
      pill={p.pill}
      rtl={p.copy.rtl}
      phase={p.phase}
      bare={p.f.lay === 'post'}
      maxW={p.f.lay === 'post' ? box.w - 2 : box.w}
      maxH={box.h}
      onMeasured={p.onMeasured}
    />
  );
  const m = p.measure;
  const dimOK = m && m.w === p.f.w && m.h === p.f.h;
  const kbOK = m?.kb != null && (!p.f.maxKB || m.kb <= p.f.maxKB);
  const width = p.f.lay === 'post' ? box.w : displaySize(p.f, box.w, box.h).w + 20;
  return (
    <figure className={`ccs-proof${p.changed ? ' changed' : ''}`} style={{ width, margin: 0 }}>
      {p.f.lay === 'post' ? (
        <div className="ccs-post" dir={p.copy.rtl ? 'rtl' : 'ltr'}>
          <div className="ph">
            <div className="av">{p.logo ? <img src={p.logo} alt="" /> : p.cfg.brand.name.slice(0, 2)}</div>
            <div>
              <div className="nm">{p.cfg.brand.name}</div>
              <div className="sp">Sponsored</div>
            </div>
          </div>
          <div className="pt">{p.copy.sub || p.copy.body}</div>
          {creative}
          <div className="pf">
            <span>
              <span className="u">{p.site}</span>
              <b>{p.copy.headline}</b>
            </span>
            <span className="btn">{p.cta}</span>
          </div>
        </div>
      ) : (
        creative
      )}
      <figcaption className="ccs-spec">
        <span className="nm">
          <b>{p.f.name}</b>
          <span>
            {p.f.w}×{p.f.h}
          </span>
        </span>
        <span className="ccs-checks" aria-live="polite">
          {!m ? (
            <span>Checking…</span>
          ) : (
            <>
              <span className={dimOK ? 'ok' : 'no'}>{dimOK ? '✓' : '✗'} Size</span>
              {m.kb != null ? (
                <span className={kbOK ? 'ok' : 'no'}>
                  {kbOK ? '✓' : '✗'} {m.kb.toFixed(0)} KB{p.f.maxKB ? ` of ${p.f.maxKB}` : ''}
                </span>
              ) : (
                <span className="no">✗ Weight unknown (no public link)</span>
              )}
              <span>{p.copy.rtl ? 'Right to left' : 'Left to right'}</span>
              <span>{m.cdn ? 'CDN crop' : 'Browser crop'}</span>
              {m.error && <span className="no">✗ {m.error}</span>}
            </>
          )}
        </span>
        <span className="acts">
          <button className="ccs-btn small" onClick={p.onPayload}>
            Payload
          </button>
          <button className="ccs-btn small" onClick={p.onDownload}>
            Download PNG
          </button>
          <button className="ccs-btn small" onClick={p.onSpec}>
            Spec
          </button>
        </span>
      </figcaption>
    </figure>
  );
}

function listNames(names: string[]) {
  return names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
}

function langName(code: string) {
  try {
    return new Intl.DisplayNames(['en'], { type: 'language' }).of(code) ?? code;
  } catch {
    return code;
  }
}
