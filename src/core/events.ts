import type { SimConfig } from './config';

/** A Content Hub change, normalised from the API-call action body or a local replay. */
export interface ChEvent {
  kind: 'status' | 'dates' | 'saved' | 'other';
  origin: 'live' | 'replay' | 'hub';
  targetId: number;
  definition?: string;
  title?: string;
  /** Entity id of the new lifecycle status (resolve to an identifier with the API). */
  statusId?: number;
  /** Lifecycle status name when already known (replays). */
  status?: string;
  /** New end date for an offer or campaign. */
  end?: string;
  raw: unknown;
  at: Date;
}

const ids = (v: unknown) => String(v ?? '').split(/[|;,]/).map((s) => s.trim()).filter(Boolean);

export function parseActionBody(body: any, origin: ChEvent['origin'], cfg: SimConfig): ChEvent {
  const ctx = body?.context ?? {};
  const sem = body?.saveEntityMessage ?? body?.SaveEntityMessage ?? {};
  const targetId = Number(sem.TargetId ?? ctx.targetId ?? 0);
  const cs = sem.ChangeSet ?? {};
  const base = { origin, targetId, definition: sem.TargetDefinition, title: ctx.title ?? ctx.offerName, raw: body, at: new Date() };
  const rc = (cs.RelationChanges ?? []).find((r: any) => r.Relation === cfg.asset.statusRelation);
  if (rc || ctx.event === 'asset.status_changed') {
    const sid = rc?.NewValues?.[0] ?? ids(ctx.status)[0];
    return { ...base, kind: 'status', statusId: Number(sid) || undefined, status: ctx.statusName };
  }
  const endNames = new Set(['EndDate', ...(cfg.offer?.end ?? []), ...cfg.campaign.end]);
  const pc = (cs.PropertyChanges ?? []).find((p: any) => endNames.has(p.Property));
  if (pc || ctx.event === 'offer.changed') {
    const end = pc?.NewValue ?? ctx.end;
    return { ...base, kind: 'dates', end: end && !isNaN(+new Date(end)) ? new Date(end).toISOString() : undefined };
  }
  return { ...base, kind: 'other' };
}

/** Subscribe to the ntfy.sh topic the Content Hub actions post to. Returns an unsubscribe. */
export function subscribeNtfy(topic: string, onEvent: (body: unknown) => void, onState: (s: 'live' | 'offline') => void) {
  const es = new EventSource(`https://ntfy.sh/${encodeURIComponent(topic)}/sse`);
  es.onopen = () => onState('live');
  es.onerror = () => onState('offline');
  es.onmessage = async (e) => {
    try {
      const msg = JSON.parse(e.data);
      let txt: string = msg.message ?? '';
      if (msg.attachment?.url) txt = await (await fetch(msg.attachment.url)).text();
      let body: unknown;
      try {
        body = JSON.parse(txt);
      } catch {
        body = { raw: txt };
      }
      onEvent(body);
    } catch (err) {
      console.warn('[channel-simulator] event parse failed', err);
    }
  };
  return () => es.close();
}

/** Content Hub dispatches ENTITY_SAVED on window when a user saves an entity in the same browser. */
export function subscribeHubSaves(onSaved: (id: number, definition: string) => void) {
  const h = (evt: Event) => {
    const d = (evt as CustomEvent<{ id: number; definitionName: string }>).detail;
    if (d?.id) onSaved(d.id, d.definitionName);
  };
  window.addEventListener('ENTITY_SAVED', h);
  return () => window.removeEventListener('ENTITY_SAVED', h);
}
