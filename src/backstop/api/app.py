"""FastAPI surface over the batch pipeline.

SEAM: batches live in memory here. In production the ledger is Postgres and these
endpoints read the projection rather than a dict — the shapes below are the contract
either way, so the frontend does not change when the store does.

    python -m backstop.api            # http://127.0.0.1:8010

Deployed, the same process also serves the built console (`console/dist`), so one
container is one URL and the console stays same-origin as it is in development.
Two environment variables bound what a public visitor can spend:

    BACKSTOP_MAX_CASES       largest batch a request may ask for (default 40000)
    BACKSTOP_LLM_MAX_CALLS   ceiling on model calls per batch   (default 5000)

What the planner learns is carried between batches when a batch asks for it
(`carry=true`), as `--actions table.json` does for the CLI. Set BACKSTOP_DATA_DIR and
the table is also written to `actions.json` there, so it outlives a restart.
"""

from __future__ import annotations

import json
import os
from dataclasses import dataclass, field
from datetime import datetime
from pathlib import Path
from threading import Lock
from typing import Any

from fastapi import FastAPI, HTTPException, Query
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse

from ..diagnosis.llm import ClaudeDiagnoser
from ..domain.case import Case
from ..domain.types import Arm, CaseState, rupees
from ..measurement.report import FDR_ALPHA, apply_fdr, compute_lift, decompose
from ..planner.learning import ActionModel
from ..reporting.whynot import RULE_NAMES, extract
from ..runner import BatchResult, run

app = FastAPI(title="Backstop", version="0.1.0")

# The console is served from a different origin in development.
app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://localhost:5180", "http://127.0.0.1:5180"],
    allow_methods=["GET", "POST"],
    allow_headers=["*"],
)


@dataclass(slots=True)
class StoredBatch:
    batch_id: str
    params: dict[str, Any]
    result: BatchResult
    created_at: datetime = field(default_factory=datetime.now)
    # The summary bootstraps the money interval, which costs seconds; a finished
    # batch never changes, so it is computed once.
    summary: dict[str, Any] | None = None


_BATCHES: dict[str, StoredBatch] = {}
_ORDER: list[str] = []
_LOCK = Lock()
_MAX_BATCHES = 8  # keep memory bounded; this is a demo surface, not a warehouse


def _store(batch: StoredBatch) -> None:
    # BACKSTOP_MAX_BATCHES lowers it on a small host: a 6,000-case batch holds ~60 MB.
    keep = max(1, _env_int("BACKSTOP_MAX_BATCHES", _MAX_BATCHES))
    with _LOCK:
        _BATCHES[batch.batch_id] = batch
        _ORDER.append(batch.batch_id)
        while len(_ORDER) > keep:
            _BATCHES.pop(_ORDER.pop(0), None)


@dataclass(slots=True)
class _Learned:
    """The planner's table as it stands after the last batch that carried it."""

    model: ActionModel | None = None
    batches: int = 0
    loaded: bool = False


_LEARNED = _Learned()
_LEARNED_LOCK = Lock()


def _actions_path() -> Path | None:
    data_dir = os.environ.get("BACKSTOP_DATA_DIR")
    return Path(data_dir) / "actions.json" if data_dir else None


def _learned() -> _Learned:
    """Loads the persisted table on first use. Call with _LEARNED_LOCK held."""
    if not _LEARNED.loaded:
        _LEARNED.loaded = True
        path = _actions_path()
        if path is not None and path.is_file():
            raw = path.read_text()
            _LEARNED.model = ActionModel.from_json(raw)
            _LEARNED.batches = int(json.loads(raw).get("batches", 1))
    return _LEARNED


def _save_learned(model: ActionModel, batches: int) -> None:
    path = _actions_path()
    if path is None:
        return
    raw = json.loads(model.to_json())
    raw["batches"] = batches
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix(".tmp")
    tmp.write_text(json.dumps(raw))
    tmp.replace(path)  # never leave a half-written table behind


def _model_json(model: ActionModel | None, batches: int, top: int = 12) -> dict[str, Any]:
    arms = model.general_arms() if model is not None else []
    return {
        "batches_carried": batches,
        "arms_learned": model.arms_learned() if model is not None else 0,
        "arms": [
            {"action": label, "trials": trials, "observed": round(observed, 4),
             "posterior": round(posterior, 4)}
            for label, trials, observed, posterior in arms[:top]
        ],
    }


def _get(batch_id: str) -> StoredBatch:
    batch = _BATCHES.get(batch_id)
    if batch is None:
        raise HTTPException(404, f"no batch {batch_id}; run one first")
    return batch


def _lift_json(lift) -> dict[str, Any]:
    return {
        "treated_n": lift.treated.n,
        "treated_rate": round(lift.treated.rate, 4),
        "holdout_n": lift.holdout.n,
        "holdout_rate": round(lift.holdout.rate, 4),
        "lift_pp": round(lift.lift_pp, 2),
        "ci_pp": round(lift.ci_pp, 2),
        # Clears its own interval; see `survives_fdr` before calling it a finding.
        "significant": lift.significant,
        "p_value": round(lift.p_value, 5),
        "q_value": round(lift.q_value, 5),
        "survives_fdr": lift.survives_fdr,
        "testable": lift.testable,
        "incremental_paise": lift.incremental_paise,
        "incremental_ci_paise": lift.incremental_ci_paise,
    }


@app.post("/api/batches")
def create_batch(
    cases: int = Query(4000, ge=100, le=40_000),
    days: int = Query(14, ge=1, le=60),
    holdout: float = Query(0.10, ge=0.02, le=0.5),
    seed: int = Query(42),
    llm: str = Query("auto", pattern="^(auto|claude|none)$"),
    llm_max: int = Query(400, ge=0, le=5000),
    carry: bool = Query(False, description="start from, and update, the learned table"),
) -> dict[str, Any]:
    """Run a batch synchronously and return its summary.

    Synchronous on purpose: a 6,000-case batch takes ten to twenty seconds on one
    core, summary included, and a job queue
    would be infrastructure the reviewer has to run for no benefit. With `llm=claude`
    it is as slow as the residual is large — the console shows the call count.
    """
    max_cases = _env_int("BACKSTOP_MAX_CASES", 40_000)
    if cases > max_cases:
        raise HTTPException(
            400, f"this deployment runs batches of at most {max_cases:,} cases; "
                 f"run the CLI locally for larger ones")
    llm_max = min(llm_max, _env_int("BACKSTOP_LLM_MAX_CALLS", 5000))
    diagnoser = None
    if llm in ("auto", "claude"):
        diagnoser = ClaudeDiagnoser.from_env(max_calls=llm_max)
        if diagnoser is None and llm == "claude":
            raise HTTPException(
                400, "llm=claude needs ANTHROPIC_API_KEY on the API process and the "
                     "[llm] extra installed")
    if carry:
        # Held across the run: two carrying batches at once would each start from the
        # same table and the second to finish would erase what the first learned.
        with _LEARNED_LOCK:
            state = _learned()
            # A copy, so a batch that fails part-way leaves the carried table intact.
            start = (ActionModel.from_json(state.model.to_json())
                     if state.model is not None else None)
            carried_from = state.batches
            result = run(cases, days, holdout, seed, llm=diagnoser, actions=start)
            state.model = result.actions
            state.batches += 1
            _save_learned(state.model, state.batches)
    else:
        carried_from = 0
        result = run(cases, days, holdout, seed, llm=diagnoser)
    batch_id = f"b{len(_ORDER) + 1:03d}-{seed}-{cases}"
    stored = StoredBatch(batch_id, {"cases": cases, "days": days,
                                    "holdout": holdout, "seed": seed,
                                    "llm": result.llm.model or "none",
                                    "carry": carry,
                                    "carried_from_batches": carried_from}, result)
    _store(stored)
    return summary(batch_id)


@app.get("/api/batches")
def list_batches() -> list[dict[str, Any]]:
    return [
        {
            "batch_id": b.batch_id,
            "params": b.params,
            "created_at": b.created_at.isoformat(timespec="seconds"),
            "cases": len(b.result.cases),
        }
        for b in (_BATCHES[i] for i in reversed(_ORDER))
    ]


@app.get("/api/batches/{batch_id}")
def summary(batch_id: str) -> dict[str, Any]:
    b = _get(batch_id)
    if b.summary is None:
        b.summary = _summarise(b)
    return b.summary


def _summarise(b: StoredBatch) -> dict[str, Any]:
    cases = b.result.cases
    overall = compute_lift(cases, money_ci_draws=400)
    # One correction across every slice the console shows, for the same reason the
    # CLI applies one: the reader sees them together.
    groups = {name: decompose(cases, fn) for name, fn in (
        ("case_type", lambda c: c.case_type.value),
        ("cause", lambda c: c.cause.value),
        ("amount_band", lambda c: c.amount_band()),
        ("issuer", lambda c: c.issuer),
        ("tier", lambda c: c.tier or "n/a"),
    )}
    tested = apply_fdr(groups)
    r = b.result.restraint
    treated = [c for c in cases if c.arm is Arm.TREATED]
    at_risk = sum(c.amount_paise for c in cases)

    return {
        "batch_id": b.batch_id,
        "params": b.params,
        "created_at": b.created_at.isoformat(timespec="seconds"),
        "config_version": b.result.config_version,
        "synthetic": True,
        "headline": {
            "cases": len(cases),
            "amount_at_risk_paise": at_risk,
            "amount_at_risk": rupees(at_risk),
            "gross_paise": overall.treated.amount_recovered,
            "gross": rupees(overall.treated.amount_recovered),
            "incremental_paise": overall.incremental_paise,
            "incremental": rupees(overall.incremental_paise),
            "incremental_ci": rupees(overall.incremental_ci_paise),
            "action_cost_paise": b.result.action_cost,
            "action_cost": rupees(b.result.action_cost),
            "net_paise": overall.incremental_paise - b.result.action_cost,
            "net": rupees(overall.incremental_paise - b.result.action_cost),
        },
        "lift": _lift_json(overall),
        "decomposition": {name: {k: _lift_json(v) for k, v in buckets.items()}
                          for name, buckets in groups.items()},
        "fdr": {"alpha": FDR_ALPHA, "tests": tested},
        "llm": {
            "enabled": b.result.llm.enabled,
            "model": b.result.llm.model,
            "residual_cases": b.result.llm.residual_cases,
            "calls": b.result.llm.calls,
            "resolved": b.result.llm.resolved,
            "refusals": b.result.llm.refusals,
            "input_tokens": b.result.llm.input_tokens,
            "output_tokens": b.result.llm.output_tokens,
        },
        "restraint": {
            "suppressed": r.suppressed,
            "escalated": r.escalated,
            "contacts_sent": r.contacts_sent,
            "contacts_per_recovery": round(
                r.contacts_per_recovery(overall.treated.recovered), 3),
            "opt_outs": r.opt_outs,
            "retry_ruled_out_by_network": r.retry_ruled_out_by_network,
            "fee_events_avoided": r.fee_events_avoided,
            "promises_made": r.promises_made,
            "promises_kept": r.promises_kept,
            "promises_broken": r.promises_broken,
            "denied_by_rule": dict(sorted(r.denied_by_rule.items())),
            "amount_withheld_paise": sum(
                c.amount_paise for c in cases if c.state is CaseState.SUPPRESSED),
        },
        # The learning components, so the console can show them working: T2 (cohort
        # posterior), the planner's Thompson-sampled action table, and the outbox.
        "learning": {
            "carried_from_batches": b.params.get("carried_from_batches", 0),
            "cohorts_learned": b.result.cohorts_learned,
            "cohorts_confident": b.result.cohorts_confident,
            "decisions_priced_by_t2": b.result.decisions_priced_by_t2,
            "dispatched": b.result.dispatched,
            "deduped": b.result.deduped,
            "redispatched": b.result.redispatched,
            **_model_json(b.result.actions, b.params.get("carried_from_batches", 0) + 1),
        },
        "ledger_events": len(b.result.ledger),
        "treated": len(treated),
    }


@app.get("/api/batches/{batch_id}/rules")
def rules(batch_id: str) -> list[dict[str, Any]]:
    b = _get(batch_id)
    data = extract(b.result.cases, b.result.ledger, max_rows=1, max_timelines=0)
    return [
        {
            "rule_id": r.rule_id,
            "name": r.name,
            "decisions": r.decisions,
            "cases_stopped": r.cases_stopped,
            "contacts_prevented": r.contacts_prevented,
            "amount_withheld_paise": r.amount_withheld,
            "dispositions": r.dispositions,
        }
        for r in data.rules
    ]


@app.get("/api/batches/{batch_id}/cases")
def stopped_cases(
    batch_id: str,
    rule: str | None = None,
    disposition: str | None = None,
    state: str | None = None,
    q: str | None = None,
    limit: int = Query(100, ge=1, le=1000),
    offset: int = Query(0, ge=0),
) -> dict[str, Any]:
    """Cases the policy engine stopped at least once — the Why-not feed."""
    b = _get(batch_id)
    data = extract(b.result.cases, b.result.ledger, max_rows=20_000, max_timelines=0)

    rows = data.rows
    if rule:
        rows = [r for r in rows if rule in r["rules"] or r["stopping_rule"] == rule]
    if disposition:
        rows = [
            r for r in rows
            if any(d["disposition"] == disposition for d in r["decisions"])
            or (disposition == "suppress" and r["state"] == "suppressed")
        ]
    if state:
        rows = [r for r in rows if r["state"] == state]
    if q:
        needle = q.lower()
        rows = [
            r for r in rows
            if needle in " ".join(
                [r["id"], r["cause"], r["issuer"], r["reason"], r["type"],
                 r["stopping_rule"], " ".join(r["rules"])]).lower()
        ]

    page = rows[offset: offset + limit]
    for row in page:
        row.pop("timeline", None)
        row.pop("decisions", None)
    return {
        "total": len(rows),
        "offset": offset,
        "limit": limit,
        "states": sorted({r["state"] for r in data.rows}),
        "rows": page,
    }


@app.get("/api/batches/{batch_id}/cases/{case_id}")
def case_replay(batch_id: str, case_id: str) -> dict[str, Any]:
    """Everything the ledger holds for one case, in order. The audit trail."""
    b = _get(batch_id)
    case: Case | None = next(
        (c for c in b.result.cases if c.case_id == case_id), None)
    if case is None:
        raise HTTPException(404, f"no case {case_id} in {batch_id}")

    events = sorted(b.result.ledger.events_for(case_id), key=lambda e: e.occurred_at)
    return {
        "case": {
            "id": case.case_id,
            "type": case.case_type.value,
            "amount_paise": case.amount_paise,
            "amount": rupees(case.amount_paise),
            "issuer": case.issuer,
            "network": case.network,
            "advice_code": case.advice_code,
            "instrument": case.instrument,
            "failure_code": case.failure_code,
            "cause": case.cause.value,
            "tier": case.tier,
            "free_text": case.free_text,
            "due_at": case.due_at.isoformat(sep=" ", timespec="minutes") if case.due_at else None,
            "promise_status": case.promise_status,
            "promise_until": (case.promise_until.isoformat(sep=" ", timespec="minutes")
                              if case.promise_until else None),
            "promises_broken": case.promises_broken,
            "state": case.state.value,
            "arm": case.arm.value,
            "stopping_rule": case.stopping_rule,
            "reason": case.terminal_reason,
            "contacts": case.contacts_total,
            "retries": case.retries_used,
        },
        "events": [
            {
                "ts": e.occurred_at.isoformat(sep=" ", timespec="minutes"),
                "kind": e.kind.value,
                "actor": e.actor,
                "rules": list(e.rule_ids),
                "payload": {k: str(v) for k, v in e.payload.items()},
            }
            for e in events
        ],
    }


@app.get("/api/rules")
def rule_catalogue() -> dict[str, str]:
    return dict(RULE_NAMES)


@app.get("/api/model")
def learned_model() -> dict[str, Any]:
    """The table the next `carry=true` batch will start from."""
    with _LEARNED_LOCK:
        state = _learned()
        return _model_json(state.model, state.batches, top=50)


@app.post("/api/model/reset")
def reset_model() -> dict[str, Any]:
    """Forget what was learned: the next carrying batch starts from the flat prior."""
    with _LEARNED_LOCK:
        state = _learned()
        state.model, state.batches = None, 0
        path = _actions_path()
        if path is not None and path.exists():
            path.unlink()
        return _model_json(None, 0)


@app.get("/api/health")
def health() -> dict[str, Any]:
    # max_cases lets the console open on a batch this deployment will accept.
    return {"ok": True, "batches": len(_ORDER),
            "max_cases": _env_int("BACKSTOP_MAX_CASES", 40_000)}


def _env_int(name: str, default: int) -> int:
    """Read at request time, so a deployment can change it without a rebuild."""
    try:
        return int(os.environ.get(name, default))
    except ValueError:
        return default


def _console_dir() -> Path:
    # src/backstop/api/app.py -> repository root -> console/dist
    default = Path(__file__).resolve().parents[3] / "console" / "dist"
    return Path(os.environ.get("BACKSTOP_CONSOLE_DIR", default)).resolve()


# Registered last, so every /api route above wins. Serves the built console and falls
# back to index.html for client-side paths. With no build present it says how to make
# one rather than returning a bare 404 — `npm run dev` is still the development path.
@app.get("/{path:path}", include_in_schema=False)
def console(path: str) -> FileResponse:
    if path == "api" or path.startswith("api/"):
        raise HTTPException(404, f"no API route /{path}")
    root = _console_dir()
    index = root / "index.html"
    if not index.is_file():
        raise HTTPException(
            404, "console not built: run `npm run build` in console/, or use "
                 "`npm run dev` and open http://localhost:5180")
    target = (root / path).resolve()
    if path and target.is_file() and target.is_relative_to(root):
        return FileResponse(target)
    return FileResponse(index)
