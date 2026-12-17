import { useEffect, useState } from "react";
import { api, type CasePage, type CaseRow, type Replay, type RuleRollup, type Summary } from "./api";
import { Card } from "./ui";
import { n } from "./format";

export function WhyNot({ summary, rules }: { summary: Summary; rules: RuleRollup[] }) {
  const [rule, setRule] = useState("");
  const [disposition, setDisposition] = useState("");
  const [state, setState] = useState("");
  const [q, setQ] = useState("");
  const [page, setPage] = useState<CasePage | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [replay, setReplay] = useState<Replay | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    let live = true;
    setLoading(true);
    api
      .cases(summary.batch_id, { rule, disposition, state, q, limit: 150 })
      .then((p) => live && setPage(p))
      .catch(() => live && setPage(null))
      .finally(() => live && setLoading(false));
    return () => {
      live = false;
    };
  }, [summary.batch_id, rule, disposition, state, q]);

  useEffect(() => {
    if (!selected) return setReplay(null);
    let live = true;
    api
      .replay(summary.batch_id, selected)
      .then((r) => live && setReplay(r))
      // A selection can outlive its batch (a new run while a row is open). The case
      // is simply gone; drop the selection instead of leaving a rejected promise.
      .catch(() => {
        if (live) {
          setReplay(null);
          setSelected(null);
        }
      });
    return () => {
      live = false;
    };
  }, [summary.batch_id, selected]);

  return (
    <div className="row2">
      <div style={{ minWidth: 0 }}>
        <Card
          title="Stopped cases"
          meta={
            loading
              ? "loading…"
              : page
                ? `${n(page.rows.length)} of ${n(page.total)}`
                : ""
          }
          bodyless
        >
          <div className="controls">
            <input
              type="search"
              placeholder="Search case id, cause, issuer, reason…"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              aria-label="Search stopped cases"
            />
            <select
              value={disposition}
              onChange={(e) => setDisposition(e.target.value)}
              aria-label="Disposition"
            >
              <option value="">All dispositions</option>
              <option value="suppress">suppress</option>
              <option value="deny">deny</option>
              <option value="defer">defer</option>
              <option value="hard_stop">hard stop</option>
            </select>
            <select value={state} onChange={(e) => setState(e.target.value)} aria-label="Outcome">
              <option value="">All outcomes</option>
              {(page?.states ?? []).map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
            <button
              className="btn sm"
              onClick={() => {
                setRule("");
                setDisposition("");
                setState("");
                setQ("");
              }}
            >
              Clear
            </button>
          </div>
          <div className="scroll" style={{ maxHeight: 520 }}>
            <table>
              <thead>
                <tr>
                  <th>Case</th>
                  <th className="num">Amount</th>
                  <th>Cause</th>
                  <th>Issuer</th>
                  <th>Outcome</th>
                  <th>Stopped by</th>
                  <th>Rules fired</th>
                  <th className="num">Stops</th>
                </tr>
              </thead>
              <tbody>
                {(page?.rows ?? []).map((row) => (
                  <CaseRowView
                    key={row.id}
                    row={row}
                    selected={row.id === selected}
                    onSelect={() => setSelected(row.id === selected ? null : row.id)}
                  />
                ))}
              </tbody>
            </table>
            {page && page.rows.length === 0 && <p className="empty">No cases match these filters.</p>}
          </div>
        </Card>
        {replay && (
          <div style={{ marginTop: 16 }}>
            <ReplayPanel replay={replay} />
          </div>
        )}
      </div>

      <Card title="Stopped by rule" meta="click to filter" bodyless>
        {rules.map((r) => (
          <button
            key={r.rule_id}
            className="rulebtn"
            aria-pressed={rule === r.rule_id}
            onClick={() => setRule(rule === r.rule_id ? "" : r.rule_id)}
          >
            <span className="rid">{r.rule_id}</span>
            <span className="rn">{r.name}</span>
            <span className="rs">
              {n(r.decisions)} decisions · {n(r.cases_stopped)} cases ended ·{" "}
              {n(r.contacts_prevented)} contacts stopped
            </span>
          </button>
        ))}
        <p className="note" style={{ padding: "0 16px 16px" }}>
          <code>deny</code> and <code>defer</code> stop actions, not cases, so their “cases ended” is
          legitimately zero. Only <code>suppress</code> and <code>hard stop</code> end a case.
        </p>
      </Card>
    </div>
  );
}

function CaseRowView({
  row,
  selected,
  onSelect,
}: {
  row: CaseRow;
  selected: boolean;
  onSelect: () => void;
}) {
  return (
    <tr
      className={`click ${selected ? "sel" : ""}`}
      onClick={onSelect}
      tabIndex={0}
      onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && (e.preventDefault(), onSelect())}
      aria-selected={selected}
    >
      <td className="mono ac">{row.short}</td>
      <td className="num">{row.amount_fmt}</td>
      <td>{row.cause}</td>
      <td>{row.issuer}</td>
      <td>
        <span className={`pill p-${row.state}`}>{row.state}</span>
      </td>
      <td>
        {row.stopping_rule ? (
          <>
            <span className="mono">{row.stopping_rule}</span>
            <div className="reason">{row.reason}</div>
          </>
        ) : (
          <span className="faint">—</span>
        )}
      </td>
      <td>
        {row.rules.map((r) => (
          <span className="pill" key={r}>
            {r}
          </span>
        ))}
      </td>
      <td className="num">{row.n_stops}</td>
    </tr>
  );
}

export function ReplayPanel({ replay }: { replay: Replay }) {
  const c = replay.case;
  return (
    <Card title={`Ledger replay · ${c.id.slice(0, 8)}`} meta={`${replay.events.length} events`} bodyless>
      <div style={{ padding: "12px 16px", borderBottom: "1px solid var(--ln)" }}>
        <div className="m faint" style={{ fontSize: 11.5, lineHeight: 1.7 }}>
          {c.amount} · {c.issuer} {c.network ? `(${c.network})` : ""} · {c.failure_code}
          {c.advice_code ? ` · advice ${c.advice_code}` : " · no network advice"} · {c.cause} via{" "}
          {c.tier || "n/a"} · {c.retries} retries · {c.contacts} contacts
          {c.due_at ? ` · due ${c.due_at.slice(0, 10)}` : ""}
          {c.promise_status
            ? ` · promise ${c.promise_status}${c.promise_until ? ` by ${c.promise_until.slice(0, 10)}` : ""}`
            : ""}
          {c.promises_broken > 0 ? ` · ${c.promises_broken} broken` : ""}
        </div>
        {c.free_text && (
          <p className="note" style={{ marginTop: 8 }}>
            <b>Free text</b> (what T3 was shown): “{c.free_text}”
          </p>
        )}
      </div>
      {replay.events.map((e, i) => (
        <div className="ev" key={i}>
          <span className="t">{e.ts}</span>
          <span className="k">{e.kind}</span>
          <span className="d">
            {Object.entries(e.payload).map(([k, v]) => (
              <span key={k}>
                <b>{k}</b>={v}&nbsp;&nbsp;
              </span>
            ))}
            {e.rules.length > 0 && <span className="rules">rules: {e.rules.join(", ")}</span>}
          </span>
        </div>
      ))}
    </Card>
  );
}
