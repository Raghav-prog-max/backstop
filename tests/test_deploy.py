"""The deployed shape: one process serves the API and the built console, and the
environment bounds what a public visitor can make it spend."""

from __future__ import annotations

from pathlib import Path

import pytest

pytest.importorskip("fastapi", reason="install the [serve] extra")
pytest.importorskip("httpx2", reason="TestClient needs httpx2")

from fastapi.testclient import TestClient  # noqa: E402

from backstop.api.app import app  # noqa: E402


@pytest.fixture()
def client() -> TestClient:
    return TestClient(app)


@pytest.fixture()
def built_console(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> Path:
    (tmp_path / "assets").mkdir()
    (tmp_path / "index.html").write_text("<!doctype html><div id=root>console</div>")
    (tmp_path / "assets" / "app.js").write_text("console.log('hi')")
    (tmp_path.parent / "secret.txt").write_text("outside the build")
    monkeypatch.setenv("BACKSTOP_CONSOLE_DIR", str(tmp_path))
    return tmp_path


def test_root_serves_the_built_console(client, built_console):
    r = client.get("/")
    assert r.status_code == 200
    assert "console" in r.text


def test_static_assets_are_served(client, built_console):
    r = client.get("/assets/app.js")
    assert r.status_code == 200
    assert "console.log" in r.text


def test_client_side_paths_fall_back_to_index(client, built_console):
    r = client.get("/some/client/route")
    assert r.status_code == 200
    assert "console" in r.text


def test_files_outside_the_build_are_not_served(client, built_console):
    r = client.get("/..%2Fsecret.txt")
    assert "outside the build" not in r.text


def test_api_routes_still_win_over_the_console(client, built_console):
    assert client.get("/api/health").json()["ok"] is True


def test_unknown_api_route_is_a_404_not_the_console(client, built_console):
    r = client.get("/api/nope")
    assert r.status_code == 404
    assert "console" not in r.text


def test_missing_build_says_how_to_make_one(client, tmp_path, monkeypatch):
    monkeypatch.setenv("BACKSTOP_CONSOLE_DIR", str(tmp_path / "absent"))
    r = client.get("/")
    assert r.status_code == 404
    assert "npm run build" in r.json()["detail"]


def test_batch_size_is_capped_by_the_environment(client, monkeypatch):
    monkeypatch.setenv("BACKSTOP_MAX_CASES", "500")
    r = client.post("/api/batches?cases=1000&days=2")
    assert r.status_code == 400
    assert "500" in r.json()["detail"]
    assert client.post("/api/batches?cases=400&days=2&llm=none").status_code == 200


def test_health_reports_the_batch_cap(client, monkeypatch):
    monkeypatch.setenv("BACKSTOP_MAX_CASES", "3000")
    assert client.get("/api/health").json()["max_cases"] == 3000


def test_batches_kept_in_memory_are_capped(client, monkeypatch):
    from backstop.api import app as app_module

    monkeypatch.setenv("BACKSTOP_MAX_BATCHES", "2")
    for seed in (1, 2, 3):
        client.post(f"/api/batches?cases=200&days=2&llm=none&seed={seed}")
    assert len(app_module._ORDER) == 2


def test_model_calls_are_capped_by_the_environment(client, monkeypatch):
    """A visitor's llm_max cannot raise the deployment's ceiling."""
    seen: dict[str, int] = {}

    def fake_from_env(*, max_calls: int):
        seen["max_calls"] = max_calls
        return None

    monkeypatch.setenv("BACKSTOP_LLM_MAX_CALLS", "25")
    monkeypatch.setattr("backstop.api.app.ClaudeDiagnoser.from_env", fake_from_env)
    client.post("/api/batches?cases=200&days=2&llm=auto&llm_max=5000")
    assert seen["max_calls"] == 25
