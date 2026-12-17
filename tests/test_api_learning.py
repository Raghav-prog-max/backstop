"""The ML pipeline end to end through the API: the cohort posterior (T2) and the
planner's learned action table are reported, and the table carries between batches
and across a restart when asked to."""

from __future__ import annotations

import json

import pytest

pytest.importorskip("fastapi", reason="install the [serve] extra")
pytest.importorskip("httpx2", reason="TestClient needs httpx2")

from fastapi.testclient import TestClient  # noqa: E402

from backstop.api import app as app_module  # noqa: E402

SMALL = "cases=600&days=6&llm=none"


@pytest.fixture()
def client(monkeypatch, tmp_path):
    monkeypatch.setenv("BACKSTOP_DATA_DIR", str(tmp_path))
    monkeypatch.setattr(app_module, "_LEARNED", app_module._Learned())
    return TestClient(app_module.app)


def _trials(summary: dict) -> int:
    return sum(a["trials"] for a in summary["learning"]["arms"])


def test_summary_reports_the_learning_components(client):
    s = client.post(f"/api/batches?{SMALL}&seed=3").json()
    ml = s["learning"]
    assert ml["cohorts_learned"] > 0
    assert ml["decisions_priced_by_t2"] > 0, "T2 must price real decisions"
    assert ml["dispatched"] > 0
    assert ml["arms_learned"] > 0
    arm = ml["arms"][0]
    assert set(arm) == {"action", "trials", "observed", "posterior"}
    assert 0 <= arm["posterior"] <= 1


def test_a_batch_that_does_not_carry_leaves_the_table_alone(client):
    client.post(f"/api/batches?{SMALL}&seed=3")
    assert client.get("/api/model").json()["batches_carried"] == 0


def test_carrying_batches_start_from_what_the_last_one_learned(client):
    first = client.post(f"/api/batches?{SMALL}&seed=3&carry=true").json()
    second = client.post(f"/api/batches?{SMALL}&seed=4&carry=true").json()
    assert first["params"]["carried_from_batches"] == 0
    assert second["params"]["carried_from_batches"] == 1
    # The second table holds the first batch's evidence plus its own.
    assert _trials(second) > _trials(first)
    assert client.get("/api/model").json()["batches_carried"] == 2


def test_the_table_survives_a_restart(client, tmp_path, monkeypatch):
    client.post(f"/api/batches?{SMALL}&seed=3&carry=true")
    saved = json.loads((tmp_path / "actions.json").read_text())
    assert saved["batches"] == 1 and saved["arms"]

    monkeypatch.setattr(app_module, "_LEARNED", app_module._Learned())  # a fresh process
    model = client.get("/api/model").json()
    assert model["batches_carried"] == 1
    assert model["arms_learned"] > 0


def test_reset_forgets_the_table(client, tmp_path):
    client.post(f"/api/batches?{SMALL}&seed=3&carry=true")
    assert client.post("/api/model/reset").json()["batches_carried"] == 0
    assert not (tmp_path / "actions.json").exists()
    nxt = client.post(f"/api/batches?{SMALL}&seed=4&carry=true").json()
    assert nxt["params"]["carried_from_batches"] == 0


def test_carried_learning_matches_the_cli(client):
    """The API's carry is the CLI's --actions: same seeds, same table, same result."""
    from backstop.measurement.report import compute_lift
    from backstop.planner.learning import ActionModel
    from backstop.runner import run

    client.post(f"/api/batches?{SMALL}&seed=3&carry=true")
    via_api = client.post(f"/api/batches?{SMALL}&seed=4&carry=true").json()

    table = ActionModel.from_json(run(600, 6, 0.10, 3).actions.to_json())
    via_cli = run(600, 6, 0.10, 4, actions=table)
    assert via_api["headline"]["gross_paise"] == compute_lift(
        via_cli.cases).treated.amount_recovered
