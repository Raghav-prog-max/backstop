import { useCallback, useEffect, useState } from "react";
import { api, type LlmMode, type Replay, type RuleRollup, type Summary } from "./api";
import { Learning } from "./Learning";
import { Overview } from "./Overview";
import { Pipeline } from "./Pipeline";
import { Playground } from "./Playground";
import { Logo } from "./ui";
import { n, signed } from "./format";
import { WhyNot } from "./WhyNot";

type View = "overview" | "whynot" | "learning";
type Params = {
  cases: number;
  days: number;
  holdout: number;
  seed: number;
  llm: LlmMode;
  carry: boolean;
};

const REPO = "https://github.com/Raghav-prog-max/backstop";

// carry off by default, so the opening batch is the README's reproducible one.
const DEFAULTS: Params = { cases: 6000, days: 14, holdout: 0.1, seed: 42, llm: "auto", carry: false };

/** A handful of real cases for the pipeline and the feed, as varied in outcome as
 *  the batch allows, each with its full ledger replay. */
async function sampleCases(batchId: string): Promise<Replay[]> {
  const page = await api.cases(batchId, { limit: 60 });
  const byState = new Map<string, string[]>();
  for (const r of page.rows) byState.set(r.state, [...(byState.get(r.state) ?? []), r.id]);
  const picked: string[] = [];
  while (picked.length < 8 && [...byState.values()].some((v) => v.length)) {
    for (const ids of byState.values()) {
      const id = ids.shift();
      if (id && picked.length < 8) picked.push(id);
    }
  }
  const replays = await Promise.all(picked.map((id) => api.replay(batchId, id).catch(() => null)));
  return replays.filter((r): r is Replay => r !== null);
}

export default function App() {
  const [params, setParams] = useState<Params>(DEFAULTS);
  const [summary, setSummary] = useState<Summary | null>(null);
  const [rules, setRules] = useState<RuleRollup[]>([]);
  const [samples, setSamples] = useState<Replay[]>([]);
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [view, setView] = useState<View>("overview");
  const [carried, setCarried] = useState<number | null>(null);
  const [apiUp, setApiUp] = useState<boolean | null>(null);

  const refreshModel = useCallback(async () => {
    try {
      setCarried((await api.model()).batches_carried);
    } catch {
      setCarried(null);
    }
  }, []);

  const resetModel = useCallback(async () => {
    try {
      setCarried((await api.resetModel()).batches_carried);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }, []);

  const runBatch = useCallback(
    async (p: Params) => {
      setRunning(true);
      setError(null);
      try {
        const s = await api.runBatch(p);
        setSummary(s);
        setApiUp(true);
        const [r, smp] = await Promise.all([api.rules(s.batch_id), sampleCases(s.batch_id)]);
        setRules(r);
        setSamples(smp);
      } catch (e) {
        setError(e instanceof Error ? e.message : String(e));
      } finally {
        setRunning(false);
        void refreshModel();
      }
    },
    [refreshModel],
  );

  // Open on a real batch rather than an empty shell, at the largest size this
  // deployment accepts — a small host caps it.
  useEffect(() => {
    void (async () => {
      let first = DEFAULTS;
      try {
        const { max_cases } = await api.health();
        setApiUp(true);
        if (max_cases < DEFAULTS.cases) {
          first = { ...DEFAULTS, cases: max_cases };
          setParams(first);
        }
      } catch {
        setApiUp(false);
      }
      await runBatch(first);
    })();
  }, [runBatch]);

  const go = (v: View) => {
    setView(v);
    document.getElementById("console")?.scrollIntoView();
  };

  const runNow = () => {
    document.getElementById("console")?.scrollIntoView();
    if (!running) void runBatch(params);
  };

  const stopped = rules.reduce((a, r) => a + r.decisions, 0);

  return (
    <>
      <header className="nav">
        <div className="wrap">
          <a className="logo" href="#top">
            <Logo />
            BACKSTOP
          </a>
          <nav>
            <a href="#pipeline">Pipeline</a>
            <a href="#console">Console</a>
            <a href="#console" onClick={() => setView("whynot")}>
              Why not
            </a>
            <a href="#developers">Developers</a>
          </nav>
          <span className="sp" />
          <span className="pill-warn">SYNTHETIC DATA</span>
          <a className="btn src" href={REPO} target="_blank" rel="noreferrer">
            Source
          </a>
          <button className="btn pri" onClick={runNow} disabled={running}>
            {running ? (
              <>
                <span className="spin" /> Running
              </>
            ) : (
              "Run a batch"
            )}
          </button>
        </div>
      </header>

      <section className="hero" id="top">
        <div className="wrap">
          <span className="eyebrow">
            <span className={`dot ${running ? "pulse" : ""}`} />
            {summary
              ? `Last batch: ${n(summary.headline.cases)} cases · ${n(summary.ledger_events)} ledger events · policy ${summary.config_version}`
              : "Running the first batch…"}
          </span>
          <h1>Recover revenue without overspending trust.</h1>
          <p className="sub">
            Backstop detects revenue at risk, diagnoses why it is leaking, and runs bounded
            recovery under a compliance budget it is not allowed to overspend. The model
            proposes; a deterministic policy engine disposes.
          </p>
          <div className="cta">
            <button className="btn pri" onClick={runNow} disabled={running}>
              Run a batch
            </button>
            <button className="btn" onClick={() => go("whynot")}>
              See what it refused to do
            </button>
          </div>
          <Pipeline summary={summary} samples={samples} />
        </div>
      </section>

      <section className="sec" id="console">
        <div className="wrap">
          <div className="shead">
            <div className="lb">THE OPERATOR CONSOLE</div>
            <h2>Every rupee, every retry, every rule that said no — in one surface.</h2>
            <p>
              Lift is measured against an untouched holdout, not credited from gross. Each
              slice is corrected for multiplicity, and every decision replays from the
              append-only ledger.
            </p>
          </div>

          <div className="appshell">
            <div className="appbar">
              <label className="ctl">
                CASES
                <input
                  type="number"
                  min={100}
                  max={40000}
                  step={500}
                  value={params.cases}
                  onChange={(e) => setParams({ ...params, cases: Number(e.target.value) })}
                />
              </label>
              <label className="ctl">
                DAYS
                <input
                  type="number"
                  min={1}
                  max={60}
                  value={params.days}
                  style={{ width: 54 }}
                  onChange={(e) => setParams({ ...params, days: Number(e.target.value) })}
                />
              </label>
              <label className="ctl">
                HOLDOUT
                <input
                  type="number"
                  min={0.02}
                  max={0.5}
                  step={0.01}
                  value={params.holdout}
                  style={{ width: 62 }}
                  onChange={(e) => setParams({ ...params, holdout: Number(e.target.value) })}
                />
              </label>
              <label className="ctl">
                SEED
                <input
                  type="number"
                  value={params.seed}
                  style={{ width: 62 }}
                  onChange={(e) => setParams({ ...params, seed: Number(e.target.value) })}
                />
              </label>
              <label
                className="ctl"
                title="T3 diagnoser for the free-text residual. auto = Claude when the API has ANTHROPIC_API_KEY, otherwise NoLLM."
              >
                MODEL
                <select
                  value={params.llm}
                  onChange={(e) => setParams({ ...params, llm: e.target.value as LlmMode })}
                >
                  <option value="auto">auto</option>
                  <option value="claude">claude</option>
                  <option value="none">none</option>
                </select>
              </label>
              <label
                className="ctl"
                title="Start from the action table earlier carrying batches learned, and save what this one learns (the CLI's --actions)."
              >
                CARRY
                <input
                  type="checkbox"
                  checked={params.carry}
                  onChange={(e) => setParams({ ...params, carry: e.target.checked })}
                />
                {carried !== null && carried > 0 && (
                  <button
                    type="button"
                    className="link"
                    disabled={running}
                    onClick={() => void resetModel()}
                    title="Forget the learned table; the next carrying batch starts from a flat prior."
                  >
                    {carried} learned · reset
                  </button>
                )}
              </label>
              <button className="btn pri sm" onClick={() => void runBatch(params)} disabled={running}>
                {running ? (
                  <>
                    <span className="spin" /> Running
                  </>
                ) : (
                  "Run batch"
                )}
              </button>
              <span className="rt">
                <span className={`apistat ${apiUp === false ? "down" : ""}`}>
                  <span className={`dot ${apiUp === false ? "dg" : ""}`} />
                  {apiUp === false ? "API unreachable" : "API operational"}
                </span>
              </span>
            </div>

            <div className="appbody">
              <aside className="side" aria-label="Console sections">
                <div className="grp">OPERATE</div>
                <button aria-current={view === "overview" ? "page" : undefined} onClick={() => setView("overview")}>
                  <i />
                  Overview
                </button>
                <button aria-current={view === "whynot" ? "page" : undefined} onClick={() => setView("whynot")}>
                  <i />
                  Why not
                  {stopped > 0 && <span className="cnt">{n(stopped)}</span>}
                </button>
                <div className="grp">INTELLIGENCE</div>
                <button aria-current={view === "learning" ? "page" : undefined} onClick={() => setView("learning")}>
                  <i />
                  Learning &amp; model
                </button>
                <div className="grp">BUILD</div>
                <button onClick={() => document.getElementById("developers")?.scrollIntoView()}>
                  <i />
                  API playground
                </button>
                <button onClick={() => window.open(`${REPO}/blob/main/ARCHITECTURE.md`, "_blank", "noopener")}>
                  <i />
                  Architecture
                </button>
              </aside>

              <div className="main">
                <div className="crumbs">
                  Console<span>/</span>
                  <b>{view === "overview" ? "Overview" : view === "whynot" ? "Why not" : "Learning & model"}</b>
                  {summary && (
                    <span className="tag">
                      {summary.batch_id} · {signed(summary.lift.lift_pp)} pp
                    </span>
                  )}
                </div>

                {error && (
                  <div className="err">
                    <b>The batch did not run.</b> {error}
                    {apiUp === false && (
                      <div className="faint" style={{ marginTop: 6 }}>
                        Start the API with <code>python -m backstop.api</code>, then run a batch again.
                      </div>
                    )}
                  </div>
                )}

                {!summary && !error && <Loading />}

                {summary &&
                  (view === "overview" ? (
                    <Overview summary={summary} samples={samples} />
                  ) : view === "whynot" ? (
                    <WhyNot summary={summary} rules={rules} />
                  ) : (
                    <Learning learning={summary.learning} llm={summary.llm} />
                  ))}
              </div>
            </div>
          </div>
        </div>
      </section>

      <section className="sec" id="developers">
        <div className="wrap">
          <div className="shead">
            <div className="lb">BUILT TO BE AUDITED</div>
            <h2>An API you can read, and a ledger that shows you every decision.</h2>
            <p>
              The console is a thin client over a FastAPI surface. Send any read below against
              this deployment — the responses are the live ones, not a mock.
            </p>
          </div>
          <div className="devgrid">
            <Playground batchId={summary?.batch_id ?? null} />
            <div className="feats">
              <div className="feat">
                <div className="tagm">EXACTLY-ONCE</div>
                <h4>Duplicate contact is a compliance incident</h4>
                <p>
                  Intent is committed to the ledger before dispatch, keyed by a stable
                  idempotency key. The transactional outbox makes a retry after a crash a no-op.
                </p>
              </div>
              <div className="feat">
                <div className="tagm">APPEND-ONLY LEDGER</div>
                <h4>Audit trail is the spine, not a bolt-on</h4>
                <p>
                  One event table, one derived projection. Every replay in this console is a
                  read over it; a wrong projection is rebuilt, never patched.
                </p>
              </div>
              <div className="feat">
                <div className="tagm">PR-01 … PR-08</div>
                <h4>Four dispositions, deliberately distinct</h4>
                <p>
                  <code>deny</code>, <code>defer</code>, <code>suppress</code> and{" "}
                  <code>hard stop</code> — versioned, unit-tested rules with regulatory constants
                  pinned to their sources.
                </p>
              </div>
            </div>
          </div>
        </div>
      </section>

      <footer>
        <div className="wrap fx">
          <div>
            <span className="logo">
              <Logo />
              BACKSTOP
            </span>
            <p className="tagline">Razorpay AI Buildathon · Track 03 · AI revenue recovery.</p>
          </div>
          <p className="fnote">
            All cases on this page come from a synthetic generator with hand-calibrated mixes,
            declared as such in the source — they are not measured production rates and represent
            no real customers or payments. <a href={REPO}>Source on GitHub</a>.
          </p>
        </div>
      </footer>
    </>
  );
}

function Loading() {
  return (
    <>
      <div className="skel" style={{ height: 96 }} />
      <div className="row2">
        <div className="skel" style={{ height: 280 }} />
        <div className="skel" style={{ height: 280 }} />
      </div>
      <p className="empty">Running the first batch — a few seconds locally, longer on a small host.</p>
    </>
  );
}
