import { useEffect, useMemo, useState } from "react";
import { rupees, type LedgerEvent, type Lift, type Replay, type Summary } from "./api";
import { Card, Kpi, KV } from "./ui";
import { inr, n, pct, signed } from "./format";

export function Overview({ summary, samples }: { summary: Summary; samples: Replay[] }) {
  const h = summary.headline;
  const l = summary.lift;
  const moneySpansZero = Math.abs(l.incremental_paise) <= l.incremental_ci_paise;
  return (
    <>
      <dl className="kpis">
        <Kpi
          label="Amount at risk"
          value={inr(h.amount_at_risk_paise)}
          exact={h.amount_at_risk}
          sub={`${n(h.cases)} cases in batch`}
        />
        <Kpi
          label="Recovered gross"
          value={inr(h.gross_paise)}
          exact={h.gross}
          sub="everything the treated arm recovered"
        />
        <Kpi
          label="Recovered incremental"
          value={inr(h.incremental_paise)}
          exact={h.incremental}
          accent
          sub={
            <>
              ± {inr(l.incremental_ci_paise)} (95%)
              {moneySpansZero && <span className="wn"> · spans zero</span>}
            </>
          }
        />
        <Kpi
          label="Action cost"
          value={inr(h.action_cost_paise)}
          exact={h.action_cost}
          sub={`net ${inr(h.net_paise)} attributable`}
        />
        <Kpi
          label="Lift vs holdout"
          value={`${signed(l.lift_pp)} pp`}
          sub={
            <span className={l.significant ? "ok" : "wn"}>
              ± {l.ci_pp.toFixed(1)} · {l.significant ? "significant at 95%" : "not significant"}
            </span>
          }
        />
      </dl>

      <div className="row2">
        <Card title="Recovery rate, treated vs untouched holdout" meta="by cause">
          <CauseChart groups={summary.decomposition.cause ?? {}} />
          <div className="legend">
            <span>
              <b style={{ background: "#7C8CFF" }} />
              Treated (agent worked it)
            </span>
            <span>
              <b style={{ background: "#4A4A56" }} />
              Holdout (never contacted)
            </span>
            <span>
              <b style={{ background: "#3FD68C" }} />
              Survives FDR correction
            </span>
          </div>
          <p className="note">
            Gross credits the agent with everything the treated arm recovered; only the gap
            over the holdout is attributable — here <b>{rupees(l.incremental_paise)}</b> of{" "}
            {h.gross}.{" "}
            {moneySpansZero &&
              "That rupee interval spans zero: amounts are heavy-tailed and the holdout small, so read the percentage, not the money."}
          </p>
        </Card>
        <Card title="Lift vs untouched holdout" meta={`seed ${summary.params.seed}`}>
          <LiftBars lift={l} />
          <div style={{ marginTop: 18 }}>
            <div className="il" style={{ marginBottom: 10 }}>
              CASE MIX
            </div>
            <CaseMix groups={summary.decomposition.case_type ?? {}} />
          </div>
        </Card>
      </div>

      <div className="row2 even">
        <LedgerFeed samples={samples} />
        <Restraint summary={summary} />
      </div>

      {Object.entries(summary.decomposition).map(([dim, buckets]) => (
        <div style={{ marginTop: 16 }} key={dim}>
          <Card
            title={`Lift by ${dim.replace("_", " ")}`}
            meta={`${summary.fdr.tests} slices · Benjamini–Hochberg ${(summary.fdr.alpha * 100).toFixed(0)}% FDR`}
            bodyless
          >
            <div className="scroll">
              <table>
                <thead>
                  <tr>
                    <th>{dim.replace("_", " ")}</th>
                    <th className="num">lift pp</th>
                    <th className="num">± 95%</th>
                    <th className="num">n treated</th>
                    <th className="num">n holdout</th>
                    <th>verdict</th>
                  </tr>
                </thead>
                <tbody>
                  {Object.entries(buckets).map(([name, lf]) => (
                    <tr key={name}>
                      <td className="mono">{name}</td>
                      <td className="num">{signed(lf.lift_pp)}</td>
                      <td className="num">{lf.ci_pp.toFixed(1)}</td>
                      <td className="num">{n(lf.treated_n)}</td>
                      <td className="num">{n(lf.holdout_n)}</td>
                      <td>
                        <Verdict lf={lf} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>
        </div>
      ))}
    </>
  );
}

function Verdict({ lf }: { lf: Lift }) {
  if (lf.survives_fdr) return <span className="pill ok">significant</span>;
  if (!lf.testable) return <span className="pill">thin</span>;
  if (lf.significant)
    return (
      <span className="pill wn" title={`q = ${lf.q_value.toFixed(2)}`}>
        by chance
      </span>
    );
  return <span className="pill">flat</span>;
}

/** Grouped bars per cause: treated rate beside holdout rate, busiest causes first. */
function CauseChart({ groups }: { groups: Record<string, Lift> }) {
  const rows = Object.entries(groups)
    .sort((a, b) => b[1].treated_n - a[1].treated_n)
    .slice(0, 8);
  const W = 680;
  const H = 210;
  const B = 34; // label band at the bottom
  const top = 10;
  const plot = H - B - top;
  const bw = (W - 16) / Math.max(rows.length, 1);
  const y = (r: number) => top + plot * (1 - r);
  return (
    <svg
      viewBox={`0 0 ${W} ${H}`}
      style={{ width: "100%", height: "auto", display: "block" }}
      role="img"
      aria-label="Recovery rate by cause, treated arm beside the untouched holdout."
    >
      {[0.25, 0.5, 0.75].map((g) => (
        <g key={g}>
          <line x1={0} x2={W} y1={y(g)} y2={y(g)} stroke="#212128" />
          <text x={W - 2} y={y(g) - 4} textAnchor="end" className="nodesub">
            {g * 100}%
          </text>
        </g>
      ))}
      {rows.map(([name, lf], i) => {
        const x = 8 + i * bw;
        const w = bw * 0.3;
        return (
          <g key={name}>
            <title>
              {`${name}: treated ${pct(lf.treated_rate)} (n=${lf.treated_n}), holdout ${pct(lf.holdout_rate)} (n=${lf.holdout_n}), lift ${signed(lf.lift_pp)} pp`}
            </title>
            <rect
              x={x + bw * 0.17}
              y={y(lf.treated_rate)}
              width={w}
              height={plot * lf.treated_rate}
              rx={2}
              fill={lf.survives_fdr ? "#3FD68C" : "#7C8CFF"}
              opacity={0.85}
            />
            <rect
              x={x + bw * 0.17 + w + 3}
              y={y(lf.holdout_rate)}
              width={w}
              height={plot * lf.holdout_rate}
              rx={2}
              fill="#4A4A56"
            />
            <text x={x + bw / 2} y={H - B + 15} textAnchor="middle" className="nodesub">
              {name.length > 10 ? `${name.slice(0, 9)}…` : name}
            </text>
            <text
              x={x + bw / 2}
              y={H - B + 28}
              textAnchor="middle"
              className="nodesub"
              style={{ fill: lf.lift_pp > 0 ? "#3FD68C" : "#FF6B6B" }}
            >
              {signed(lf.lift_pp, 0)}
            </text>
          </g>
        );
      })}
      <line x1={0} x2={W} y1={y(0)} y2={y(0)} stroke="#2E2E38" />
    </svg>
  );
}

function LiftBars({ lift }: { lift: Lift }) {
  const scale = Math.max(lift.treated_rate, lift.holdout_rate, 0.01);
  return (
    <>
      <div className="armrow">
        <span>treated</span>
        <span className="track">
          <i style={{ width: `${(lift.treated_rate / scale) * 100}%` }} />
        </span>
        <span>
          {pct(lift.treated_rate)} · n={n(lift.treated_n)}
        </span>
      </div>
      <div className="armrow">
        <span>holdout</span>
        <span className="track">
          <i className="hold" style={{ width: `${(lift.holdout_rate / scale) * 100}%` }} />
        </span>
        <span>
          {pct(lift.holdout_rate)} · n={n(lift.holdout_n)}
        </span>
      </div>
      <p className={`liftline ${lift.significant ? "" : "flat"}`}>
        lift {signed(lift.lift_pp)} pp ± {lift.ci_pp.toFixed(1)}{" "}
        {lift.significant ? "(significant at 95%)" : "(not significant)"}
      </p>
    </>
  );
}

const MIX_COLORS = ["#7C8CFF", "#3FD68C", "#F5B74E", "#9A9AA6", "#FF6B6B", "#A5AFFF"];

function CaseMix({ groups }: { groups: Record<string, Lift> }) {
  const rows = Object.entries(groups).sort((a, b) => b[1].treated_n - a[1].treated_n);
  const total = rows.reduce((a, [, lf]) => a + lf.treated_n + lf.holdout_n, 0) || 1;
  return (
    <div className="methods">
      {rows.map(([name, lf], i) => {
        const share = (lf.treated_n + lf.holdout_n) / total;
        return (
          <div className="meth" key={name}>
            <div className="mt">
              <span>{name.replace(/_/g, " ")}</span>
              <b>
                {pct(share)} · <span className={lf.lift_pp > 0 ? "ok" : "dg"}>{signed(lf.lift_pp)} pp</span>
              </b>
            </div>
            <div className="track">
              <i style={{ width: `${share * 100}%`, background: MIX_COLORS[i % MIX_COLORS.length] }} />
            </div>
          </div>
        );
      })}
    </div>
  );
}

/* ------------------------------------------------------------- live feed -- */

type FeedItem = { key: string; ev: LedgerEvent; c: Replay["case"] };

function feedLine(ev: LedgerEvent): { icon: string; tone: string; title: string } {
  const p = ev.payload;
  const action = (p.action ?? "").split("/")[0].replace(/_/g, " ");
  switch (ev.kind) {
    case "detected":
      return { icon: "•", tone: "", title: `Revenue at risk detected · ${p.arm} arm` };
    case "diagnosed":
      return { icon: "?", tone: "", title: `Diagnosed ${p.cause} via ${p.tier}` };
    case "policy_decided": {
      const d = p.disposition ?? "";
      const rules = ev.rules.filter((r) => !r.startsWith("cfg:"));
      const tone = d === "allow" ? "ok" : d === "defer" ? "wn" : "dg";
      const icon = d === "allow" ? "✓" : d === "defer" ? "!" : "✕";
      return { icon, tone, title: `${action} → ${d}${rules.length ? ` (${rules.join(", ")})` : ""}` };
    }
    case "intent_queued":
      return { icon: "→", tone: "", title: `Queued ${action}` };
    case "action_result":
      return p.ok === "True"
        ? { icon: "✓", tone: "ok", title: `${action} delivered` }
        : { icon: "!", tone: "wn", title: `${action} — no response` };
    case "outcome": {
      const s = p.state ?? "";
      const tone = s === "recovered" ? "ok" : s === "escalated" ? "wn" : "dg";
      return { icon: s === "recovered" ? "✓" : s === "escalated" ? "↑" : "✕", tone, title: `Case ${s}` };
    }
    default:
      return { icon: "•", tone: "", title: ev.kind.replace(/_/g, " ") };
  }
}

/** Replays real ledger events from sampled cases, one at a time, as a stream. */
function LedgerFeed({ samples }: { samples: Replay[] }) {
  const all = useMemo<FeedItem[]>(
    () =>
      samples.flatMap((r) => r.events.map((ev, i) => ({ key: `${r.case.id}-${i}`, ev, c: r.case }))),
    [samples],
  );
  const [cursor, setCursor] = useState(6);

  useEffect(() => {
    if (!all.length) return;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (reduce) return;
    const t = setInterval(() => setCursor((c) => c + 1), 1900);
    return () => clearInterval(t);
  }, [all.length]);

  const shown: FeedItem[] = [];
  for (let i = 0; i < Math.min(7, all.length); i++) {
    const idx = (((cursor - i) % all.length) + all.length) % all.length;
    shown.push(all[idx]);
  }

  return (
    <Card title="Ledger, replayed live" meta={all.length ? `${n(cursor)} events` : "waiting"} bodyless>
      <div className="feed">
        {shown.length === 0 && <p className="empty">Run a batch to stream its ledger.</p>}
        {shown.map((it, i) => {
          const f = feedLine(it.ev);
          return (
            <div className="fitem" key={`${it.key}-${cursor - i}`}>
              <span className={`fic ${f.tone}`}>{f.icon}</span>
              <span style={{ minWidth: 0 }}>
                <span className="ftitle">{f.title}</span>
                <span className="fmeta">
                  {it.c.amount} · <em>{it.c.cause}</em> · <em>{it.c.issuer}</em>
                </span>
              </span>
              <span className="fr">
                {it.ev.ts.slice(5)}
                <small>{it.c.id.slice(0, 8)}</small>
              </span>
            </div>
          );
        })}
      </div>
    </Card>
  );
}

/* ------------------------------------------------------------- restraint -- */

function Restraint({ summary }: { summary: Summary }) {
  const r = summary.restraint;
  const stops = Object.entries(r.denied_by_rule);
  return (
    <Card title="Restraint" meta="what the agent chose not to do">
      <div style={{ display: "flex", alignItems: "flex-end", gap: 14, marginBottom: 14 }}>
        <div>
          <div className="il" style={{ marginBottom: 6 }}>
            CONTACTS PER RECOVERY
          </div>
          <div className="bignum ac">
            {r.contacts_per_recovery.toFixed(2)}
            <small> msgs</small>
          </div>
        </div>
        <span className="pill ok" style={{ marginBottom: 6 }}>
          {n(r.opt_outs)} OPT-OUTS
        </span>
      </div>
      <KV k="Cases suppressed" v={n(r.suppressed)} />
      <KV k="Money not chased" v={rupees(r.amount_withheld_paise)} />
      <KV k="Contacts sent" v={n(r.contacts_sent)} />
      <KV k="Escalated to a human" v={n(r.escalated)} />
      <KV
        k="Retry ruled out by network"
        v={`${n(r.retry_ruled_out_by_network)} (${n(r.fee_events_avoided)} fees)`}
      />
      <KV k="Promises to pay · kept / broken" v={`${n(r.promises_made)} · ${r.promises_kept} / ${r.promises_broken}`} />
      {stops.length > 0 && (
        <div className="chips">
          {stops.map(([rule, count]) => (
            <span className="pill wn" key={rule}>
              {rule} × {n(count)}
            </span>
          ))}
        </div>
      )}
    </Card>
  );
}
