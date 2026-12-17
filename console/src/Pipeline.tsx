import { useEffect, useRef, useState } from "react";
import type { LedgerEvent, Replay, Summary } from "./api";
import { n, signed } from "./format";

type Tone = "ok" | "wn" | "dg" | "ac" | "";

/** The six stages every treated case passes through, each one a ledger event kind. */
const STAGES: {
  kind: string;
  title: string;
  sub: string;
  value: (s: Summary) => string;
}[] = [
  { kind: "detected", title: "Detected", sub: "signal → case", value: (s) => `${n(s.headline.cases)} cases` },
  {
    kind: "diagnosed",
    title: "Diagnosis",
    sub: "T0 → T3 tiers",
    value: (s) => `${n(s.learning.cohorts_learned)} cohorts`,
  },
  {
    kind: "policy_decided",
    title: "Policy engine",
    sub: "PR-01 … PR-08",
    value: (s) =>
      `${n(Object.values(s.restraint.denied_by_rule).reduce((a, b) => a + b, 0))} stops`,
  },
  {
    kind: "intent_queued",
    title: "Planner",
    sub: "Thompson sampling",
    value: (s) => `${n(s.learning.arms_learned)} arms`,
  },
  {
    kind: "action_result",
    title: "Outbox",
    sub: "exactly-once",
    value: (s) => `${n(s.learning.dispatched)} sent`,
  },
  {
    kind: "outcome",
    title: "Outcome",
    sub: "vs untouched holdout",
    value: (s) => `${signed(s.lift.lift_pp)} pp`,
  },
];

const W = 1120;
const NY = 40;
const BW = 158;
const BH = 58;
const XS = STAGES.map((_, i) => 14 + i * ((W - 28 - BW) / (STAGES.length - 1)));

const stateTone = (s: string): Tone =>
  s === "recovered" ? "ok" : s === "escalated" ? "wn" : s === "suppressed" || s === "abandoned" ? "dg" : "";
const dispTone = (d: string): Tone =>
  d === "allow" ? "ok" : d === "defer" ? "wn" : d ? "dg" : "";

/** The event of `kind` worth showing: a policy stop beats an allow, when there is one. */
function eventFor(r: Replay, kind: string): LedgerEvent | undefined {
  const evs = r.events.filter((e) => e.kind === kind);
  if (kind === "policy_decided") {
    return evs.find((e) => e.payload.disposition && e.payload.disposition !== "allow") ?? evs[0];
  }
  return evs[0];
}

function detail(kind: string, e: LedgerEvent | undefined): [string, string, Tone][] {
  if (!e) return [["EVENT", "not reached", ""]];
  const p = e.payload;
  const action = (p.action ?? "").split("/")[0];
  switch (kind) {
    case "detected":
      return [["ARM", p.arm ?? "", p.arm === "holdout" ? "wn" : "ac"]];
    case "diagnosed":
      return [
        ["TIER", p.tier ?? "", "ac"],
        ["P(RECOVER)", p.recoverability ?? "", ""],
      ];
    case "policy_decided": {
      const rules = e.rules.filter((r) => !r.startsWith("cfg:"));
      return [
        ["PROPOSED", action, ""],
        ["DISPOSITION", p.disposition ?? "", dispTone(p.disposition ?? "")],
        ["RULES", rules.length ? rules.join(", ") : "none objected", rules.length ? "wn" : "ok"],
      ];
    }
    case "intent_queued":
      return [
        ["ACTION", action, "ac"],
        ["FIRES AT", (p.fire_at ?? "").replace("T", " ").slice(0, 16), ""],
      ];
    case "action_result":
      return [
        ["ACTION", action, ""],
        ["RESULT", p.ok === "True" ? "delivered" : "no response", p.ok === "True" ? "ok" : "wn"],
      ];
    case "outcome":
      return [["STATE", p.state ?? "", stateTone(p.state ?? "")]];
    default:
      return [];
  }
}

export function Pipeline({ summary, samples }: { summary: Summary | null; samples: Replay[] }) {
  const [focus, setFocus] = useState(2);
  // Which sample case each stage is showing; rotates so the strip feels live.
  const [slots, setSlots] = useState<number[]>(STAGES.map((_, i) => i));
  const pktRef = useRef<SVGGElement>(null);

  useEffect(() => {
    if (samples.length < 2) return;
    const t = setInterval(() => {
      setSlots((s) => {
        const i = Math.floor(Math.random() * s.length);
        const next = [...s];
        next[i] = (next[i] + STAGES.length) % samples.length;
        return next;
      });
    }, 2400);
    return () => clearInterval(t);
  }, [samples.length]);

  // Packets: drawn imperatively, so sixty frames a second never touch React state.
  useEffect(() => {
    const g = pktRef.current;
    if (!g || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const tones = samples.length
      ? samples.map((r) => stateTone(r.case.state) || "ac")
      : ["ac", "ok", "wn"];
    type Pkt = { seg: number; p: number; sp: number; tone: string };
    let pkts: Pkt[] = [];
    const spawn = () => {
      pkts.push({
        seg: 0,
        p: 0,
        sp: 0.012 + Math.random() * 0.008,
        tone: tones[Math.floor(Math.random() * tones.length)],
      });
      if (pkts.length > 16) pkts.shift();
    };
    for (let i = 0; i < 5; i++) spawn();
    const spawner = setInterval(spawn, 620);
    let raf = 0;
    const tick = () => {
      let out = "";
      for (const k of pkts) {
        k.p += k.sp;
        if (k.p >= 1) {
          k.p = 0;
          k.seg++;
        }
        if (k.seg >= STAGES.length - 1) continue;
        const x1 = XS[k.seg] + BW;
        const x = x1 + (XS[k.seg + 1] - x1) * k.p;
        // Colour shows only once the case has an outcome to colour it by.
        const cls = k.seg >= 3 ? k.tone : "";
        out += `<circle class="pkt ${cls}" cx="${x.toFixed(1)}" cy="${NY + BH / 2}" r="2.7" opacity=".92"/>`;
      }
      pkts = pkts.filter((k) => k.seg < STAGES.length - 1);
      g.innerHTML = out;
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => {
      clearInterval(spawner);
      cancelAnimationFrame(raf);
    };
  }, [samples]);

  const stage = STAGES[focus];
  const sample = samples.length ? samples[slots[focus] % samples.length] : null;
  const ev = sample ? eventFor(sample, stage.kind) : undefined;

  return (
    <div className="pipe" id="pipeline">
      <div className="phead">
        <span className="tl">
          <i />
          <i />
          <i />
        </span>
        <h2>Recovery pipeline · last batch</h2>
        {summary && (
          <span className="rt">
            <span>
              policy <b>{summary.config_version}</b>
            </span>
            <span>
              ledger <b>{n(summary.ledger_events)} events</b>
            </span>
            <span>
              lift{" "}
              <b>
                {signed(summary.lift.lift_pp)} ± {summary.lift.ci_pp.toFixed(1)} pp
              </b>
            </span>
          </span>
        )}
      </div>
      <div className="stage">
        <svg
          viewBox={`0 0 ${W} 130`}
          role="img"
          aria-label="Recovery pipeline: detection, diagnosis, policy engine, planner, outbox and outcome, with cases moving between stages."
          onMouseOver={(e) => {
            const el = (e.target as Element).closest("[data-i]");
            if (el) setFocus(Number(el.getAttribute("data-i")));
          }}
        >
          {STAGES.slice(0, -1).map((_, i) => (
            <path key={i} className="wire" d={`M${XS[i] + BW} ${NY + BH / 2} H${XS[i + 1]}`} />
          ))}
          {STAGES.map((s, i) => {
            const x = XS[i];
            const smp = samples.length ? samples[slots[i] % samples.length] : null;
            const tone = smp ? stateTone(smp.case.state) || "ac" : "";
            return (
              <g key={s.kind} data-i={i} tabIndex={0} onFocus={() => setFocus(i)}>
                <rect className={`nbox ${i === focus ? "on" : ""}`} x={x} y={NY} width={BW} height={BH} rx={8} />
                <text className="nodelab" x={x + 13} y={NY + 21}>
                  {s.title.toUpperCase()}
                </text>
                <text className="nodeval" x={x + 13} y={NY + 42}>
                  {summary ? s.value(summary) : "…"}
                </text>
                <circle className={`pkt ${tone}`} cx={x + BW - 16} cy={NY + 37} r={3.5} />
                <rect className="hitbox" x={x} y={NY} width={BW} height={BH} />
                <text className="nodesub" x={x + 13} y={NY + BH + 20}>
                  {s.sub}
                </text>
              </g>
            );
          })}
          <g ref={pktRef} />
        </svg>
      </div>
      <div className="insp" role="status" aria-live="polite">
        <div className="ihead">
          <div className="il">INSPECTING</div>
          <div className="iv">{stage.title}</div>
        </div>
        {sample ? (
          <>
            <dl>
              <dt>CASE</dt>
              <dd className="ac">{sample.case.id.slice(0, 8)}</dd>
            </dl>
            <dl>
              <dt>AMOUNT</dt>
              <dd>{sample.case.amount}</dd>
            </dl>
            <dl>
              <dt>CAUSE · ISSUER</dt>
              <dd>
                {sample.case.cause} · {sample.case.issuer}
              </dd>
            </dl>
            {detail(stage.kind, ev).map(([k, v, t]) => (
              <dl key={k}>
                <dt>{k}</dt>
                <dd className={t}>{v}</dd>
              </dl>
            ))}
            <dl>
              <dt>AT</dt>
              <dd>{ev ? ev.ts.slice(5) : "—"}</dd>
            </dl>
          </>
        ) : (
          <dl>
            <dt>WAITING</dt>
            <dd className="faint">running a batch to read cases from…</dd>
          </dl>
        )}
      </div>
      <div className="hintrow">
        <span className="kbd">hover</span> a stage to read that step of a real case straight off the
        append-only ledger
      </div>
    </div>
  );
}
