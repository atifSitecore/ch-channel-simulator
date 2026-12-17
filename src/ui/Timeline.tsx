import { DAY, dayStart, fmtDay } from '../core/logic';

export interface Lane {
  key: string;
  label: string;
  cls: 'camp' | 'offer' | 'rights';
  start?: string;
  end?: string;
}

interface Props {
  from: number;
  to: number;
  day: number;
  lanes: Lane[];
  onChange: (day: number) => void;
  hint: string;
}

/** The air-date scrubber: lanes for campaign, offer and rights, and a playhead for the simulated day. */
export function Timeline({ from, to, day, lanes, onChange, hint }: Props) {
  const span = Math.max(DAY, to - from);
  const pct = (t: number) => `${(Math.min(Math.max(t, from), to) - from) / span * 100}%`;
  const width = (a: number, b: number) => `${(Math.min(b, to) - Math.max(a, from)) / span * 100}%`;
  const days = Math.round(span / DAY);
  const months: number[] = [];
  for (let d = new Date(from); d.getTime() <= to; d.setUTCMonth(d.getUTCMonth() + 1, 1)) {
    const m = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1);
    if (m >= from) months.push(m);
  }
  return (
    <div className="ccs-tl">
      <div className="ccs-tl-head">
        <span className="ccs-tl-date">{fmtDay(day)}</span>
        <span className="ccs-tl-hint">{hint}</span>
      </div>
      <div className="ccs-tl-body">
        {lanes.map((l, i) => {
          const a = l.start ? dayStart(l.start) : from;
          const b = l.end ? dayStart(l.end) + DAY : to;
          if (b < from || a > to) return null;
          return (
            <div className="ccs-lane" key={l.key} style={{ top: i * 15 }}>
              <span className={l.cls} style={{ left: pct(a), width: width(a, b) }} title={`${l.label}: ${l.start ? fmtDay(l.start) : 'open'} to ${l.end ? fmtDay(l.end) : 'open'}`}>
                {l.label}
              </span>
            </div>
          );
        })}
        <div className="ccs-tl-axis">
          {months.map((m) => (
            <span key={m} className="ccs-tick" style={{ left: pct(m) }}>
              <em>{new Date(m).toLocaleDateString('en-GB', { month: 'short', timeZone: 'UTC' })}</em>
            </span>
          ))}
        </div>
        <input
          type="range"
          min={0}
          max={days}
          step={1}
          value={Math.round((day - from) / DAY)}
          onChange={(e) => onChange(from + Number(e.target.value) * DAY)}
          aria-label="Simulated date"
          aria-valuetext={fmtDay(day)}
        />
        <span className="ccs-head" style={{ left: pct(day) }} />
      </div>
    </div>
  );
}
