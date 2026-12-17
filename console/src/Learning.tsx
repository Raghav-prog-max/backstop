import type { Learning as LearningT, LlmStats } from "./api";
import { Card, KV } from "./ui";
import { n, pct } from "./format";

/** The two learners: T2's cohort posterior, which prices every policy decision, and
 *  the planner's Beta-per-arm table, which Thompson sampling draws from. The planner
 *  is told nothing about what works; this is what it worked out. */
export function Learning({ learning: l, llm }: { learning: LearningT; llm: LlmStats }) {
  const top = Math.max(...l.arms.map((a) => a.posterior), 0.01);
  return (
    <>
      <dl className="kpis">
        <div className="kpi">
          <dt>Started from</dt>
          <dd style={{ fontSize: 17 }}>
            {l.carried_from_batches === 0
              ? "flat prior"
              : `${l.carried_from_batches} earlier batch${l.carried_from_batches === 1 ? "" : "es"}`}
          </dd>
          <div className="dl">tick “carry learning” to keep the table</div>
        </div>
        <div className="kpi">
          <dt>Action arms learned</dt>
          <dd>{n(l.arms_learned)}</dd>
          <div className="dl">Beta posterior per arm</div>
        </div>
        <div className="kpi">
          <dt>Cohorts (confident)</dt>
          <dd>
            {n(l.cohorts_learned)} <span className="faint" style={{ fontSize: 15 }}>({n(l.cohorts_confident)})</span>
          </dd>
          <div className="dl">T2 survival posterior</div>
        </div>
        <div className="kpi">
          <dt>Decisions priced by T2</dt>
          <dd className="accent">{n(l.decisions_priced_by_t2)}</dd>
          <div className="dl">not the intake prior</div>
        </div>
        <div className="kpi">
          <dt>Dispatched · deduped</dt>
          <dd>
            {n(l.dispatched)} · <span className="ok">{n(l.deduped)}</span>
          </dd>
          <div className="dl">{n(l.redispatched)} re-sent after a crash</div>
        </div>
      </dl>

      <div className="row2">
        <Card title="Action table" meta="busiest arms first" bodyless>
          <div className="scroll">
            <table>
              <thead>
                <tr>
                  <th>action</th>
                  <th className="num">trials</th>
                  <th className="num">observed</th>
                  <th style={{ width: "34%" }}>posterior</th>
                </tr>
              </thead>
              <tbody>
                {l.arms.map((a) => (
                  <tr key={a.action}>
                    <td className="mono">{a.action}</td>
                    <td className="num">{n(a.trials)}</td>
                    <td className="num">{pct(a.observed)}</td>
                    <td>
                      <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                        <span className="track" style={{ flex: 1, height: 6 }}>
                          <i style={{ width: `${(a.posterior / top) * 100}%` }} />
                        </span>
                        <span className="m" style={{ fontSize: 12, width: 48, textAlign: "right" }}>
                          {pct(a.posterior)}
                        </span>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>

        <Card title="Model · T3" meta="free-text residual only">
          <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 12 }}>
            <span className={`dot ${llm.enabled ? "" : "wn"}`} />
            <b style={{ fontSize: 14 }}>{llm.enabled ? llm.model : "Off — NoLLM"}</b>
          </div>
          <KV k="Residual cases" v={n(llm.residual_cases)} />
          {llm.enabled ? (
            <>
              <KV k="Model calls" v={n(llm.calls)} />
              <KV k="Resolved to a cause" v={n(llm.resolved)} tone="ok" />
              <KV k="Refusals" v={n(llm.refusals)} />
              <KV k="Tokens in / out" v={`${n(llm.input_tokens)} / ${n(llm.output_tokens)}`} />
            </>
          ) : (
            <KV k="Diagnosed as" v="unknown (no guess)" tone="wn" />
          )}
          <p className="note">
            The model names a cause with a verbatim evidence span and never picks an action. An
            answer whose evidence is not in the text is discarded. Its lift is in the{" "}
            <em>by tier</em> table, measured against the same holdout as everything else.
          </p>
        </Card>
      </div>
    </>
  );
}
