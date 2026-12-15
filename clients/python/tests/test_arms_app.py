import json

import httpx
import pytest
from textual.widgets import Input, OptionList, TextArea

from coleo_inbox.api import Api
from coleo_inbox.arm_dialogs import SpawnDialog
from coleo_inbox.arms_app import ArmsPane
from coleo_inbox.cli import run
from coleo_inbox.workbench import WorkbenchApp


class Fleet:
    def __init__(self):
        self.rows = [
            dict(id="a/b", name="Atlas", status="busy", currentTaskSubject="Review fixes", model="fast",
                 currentContextUsed=500, contextBudget=1000, runtime={"state": "active"}),
            dict(id="two", name="Second", status="stopped"),
        ]
        self.writes = []
        self.fail = False
        self.legacy = False

    def handle(self, request):
        path = request.url.path
        if request.method != "GET":
            body = json.loads(request.content) if request.content else None
            self.writes.append((request.method, request.url.raw_path, body))
            if self.fail:
                return httpx.Response(502, json={"error": "Host unavailable"})
            if path.endswith("/kill"):
                self.rows[0]["status"] = "stopped"
            if path.endswith("/spawn"):
                if "name" in body:
                    self.rows.append(dict(id=body["name"], name=body["name"], status="starting"))
                else:
                    self.rows[1]["status"] = "starting"
            if path.endswith("/pause"):
                self.rows[0]["status"] = "paused"
            if path.endswith("/resume"):
                self.rows[0]["status"] = "idle"
            return httpx.Response(200, json={"success": True})
        if path == "/api/arms":
            assert request.url.params["includeAll"] == "true"
            return httpx.Response(200, json={"arms": self.rows})
        if self.legacy and path.endswith("/providers"):
            return httpx.Response(409, json={"error": "Update this host"})
        responses = {
            "/api/agents": {"agents": [dict(agentId=k, capabilities=["opencode-api"]) for k in ("one", "two")]},
            "/api/arms/templates": {"templates": [dict(id="compact", name="Compact")]},
            "/api/opencode/agents/one/providers": {"providers": [dict(id="a", models=[{"id": "fast"}])]},
            "/api/opencode/agents/two/providers": {"providers": [dict(id="b", models=[{"id": "deep"}])]},
        }
        if path in responses:
            return httpx.Response(200, json=responses[path])
        return httpx.Response(200, json={
            "todos": [dict(content="Check results", status="in_progress")],
            "messages": [dict(info={"role": "assistant"}, parts=[{"type": "text", "text": "Tests passed"}])],
            "activity": [dict(action="task.claimed")], "tokens": 123, "cost": 1.0,
            "arm": {"status": "stopped"},
        })


@pytest.fixture
async def fleet():
    data = Fleet()
    data.api = Api("http://fixture", transport=httpx.MockTransport(data.handle))
    try:
        yield data
    finally:
        await data.api.close()


async def test_launch_from_old_catalog(monkeypatch, tmp_path, fleet):
    path = tmp_path / "catalog.json"
    before = json.dumps({"schemaVersion": 1, "modules": [
        dict(id="tasks", title="Tasks", description="Work", renderer="tasks", symbol="checklist")]})
    path.write_text(before)
    opened = []

    async def launch(api, module, catalog):
        opened.append((module, catalog.modules[module].renderer))

    monkeypatch.setattr("coleo_inbox.cli.load_workbench", lambda: launch)
    assert await run(["tui", "arms", "--catalog", str(path)], api=fleet.api) == 0
    assert opened == [("arms", "arms")] and path.read_text() == before


async def test_live_inspector_and_session_controls(fleet):
    app = WorkbenchApp(fleet.api, "arms", live=False)
    async with app.run_test(size=(120, 35)) as pilot:
        await pilot.pause()
        pane = app.query_one(ArmsPane)
        assert pane.selected == "a/b" and "Check results" in pane.detail.plain
        for key, expected in [("2", "Tests passed"), ("3", "task.claimed"), ("4", "50%")]:
            await pilot.press(key)
            await pilot.pause()
            assert expected in pane.detail.plain
        await pilot.press("escape", "i", "m")
        app.screen.query_one(TextArea).text = "Check again"
        await pilot.pause()
        await pilot.click("#arm-send")
        await pilot.pause()
        assert fleet.writes == [("POST", b"/api/arms/a%2Fb/prompt", {"prompt": "Check again", "interrupt": True})]
        await pilot.press("x", "escape")
        assert len(fleet.writes) == 1
        await pilot.press("x")
        await pilot.click("#fleet-save")
        await pilot.pause()
        assert fleet.writes[-1] == ("POST", b"/api/arms/a%2Fb/kill", {})
        assert pane.query_one("#arm-delete").display and not pane.query_one("#arm-kill").display
        await pilot.press("d")
        await pilot.click("#fleet-save")
        await pilot.pause()
        assert fleet.writes[-1] == ("DELETE", b"/api/arms/a%2Fb", None)


async def test_spawn_switch_hosts_and_select_model(fleet):
    app = WorkbenchApp(fleet.api, "arms", live=False)
    async with app.run_test(size=(108, 40)) as pilot:
        await pilot.pause()
        await pilot.press("n")
        await pilot.pause()
        form = app.screen
        assert isinstance(form, SpawnDialog)
        form.query_one("#spawn-name", Input).value = "new one"
        form.field("template").value = "compact"
        await pilot.pause()
        form.field("provider").value = "a"
        await pilot.pause()
        form.field("model").value = "fast"
        form.field("host").value = "two"
        await pilot.pause()
        assert form.value("model") is None
        form.field("provider").value = "b"
        await pilot.pause()
        assert form.query_one("#spawn-submit").disabled
        form.field("model").value = "deep"
        form.query_one("#spawn-task", Input).value = "Review"
        await pilot.pause()
        await pilot.click("#spawn-submit")
        await pilot.pause()
        assert fleet.writes == [("POST", b"/api/arms/new%20one/spawn", dict(
            name="new one", template="compact", agentId="two", provider="b", model="deep",
            preferAgent=True, allowLocalFallback=False, initialPrompt="Review"))]
        assert app.active_pane.selected == "new one"


async def test_narrow_search_and_refresh_keep_identity(fleet):
    app = WorkbenchApp(fleet.api, "arms", live=False)
    async with app.run_test(size=(80, 24)) as pilot:
        await pilot.pause()
        pane = app.active_pane
        await pilot.press("j", "enter")
        assert pane.selected == "two" and pane.has_class("inspecting")
        fleet.rows.insert(0, dict(id="before", status="idle"))
        await pilot.press("r")
        await pilot.pause()
        assert pane.selected == "two"
        await pilot.press("escape", "slash", "f", "a", "s", "t", "enter")
        assert pane.selected == "a/b" and pane.query_one(OptionList).option_count == 1
        assert not fleet.writes
        fleet.fail = True
        await pilot.press("x")
        await pilot.click("#fleet-save")
        await pilot.pause()
        assert "Host unavailable" in pane.notice and pane.query_one("#arm-kill").display


async def test_start_saved_profile_on_older_host(fleet):
    fleet.legacy = True
    app = WorkbenchApp(fleet.api, "arms", live=False)
    async with app.run_test(size=(80, 24)) as pilot:
        await pilot.pause()
        await pilot.press("j", "a")
        await pilot.pause()
        form = app.screen
        assert form.manual and not form.query("#spawn-name")
        form.query_one("#manual-provider", Input).value = "p"
        await pilot.pause()
        assert form.query_one("#spawn-submit").disabled
        form.query_one("#manual-model", Input).value = "m"
        await pilot.pause()
        await pilot.click("#spawn-submit")
        await pilot.pause()
        assert fleet.writes == [("POST", b"/api/arms/two/spawn", dict(
            agentId="one", provider="p", model="m", preferAgent=True, allowLocalFallback=False))]


async def test_pause_resume_recovery_and_edit_do_not_target_sibling_tab(fleet):
    app = WorkbenchApp(fleet.api, "arms", live=False)
    async with app.run_test(size=(110, 32)) as pilot:
        await pilot.pause()
        first = app.active_pane
        await pilot.press("j")
        await app.open_document("arms")
        await pilot.pause()
        second = app.active_pane
        await pilot.press("p")
        await pilot.pause()
        assert second.query_one("#arm-resume").display
        await pilot.press("p")
        await pilot.pause()
        assert not second.query_one("#arm-recover").display
        fleet.rows[0]["runtime"] = {"state": "hung", "canRecover": True}
        await pilot.press("r", "u")
        await pilot.click("#fleet-save")
        await pilot.pause()
        await pilot.press("e")
        app.screen.query_one("#field-model", Input).value = "new"
        await pilot.click("#fleet-save")
        await pilot.pause()
        assert first.selected == "two" and second.selected == "a/b"
        assert fleet.writes == [
            ("POST", b"/api/arms/a%2Fb/pause", {}),
            ("POST", b"/api/arms/a%2Fb/resume", {}),
            ("POST", b"/api/arms/a%2Fb/recover", {}),
            ("PATCH", b"/api/arms/a%2Fb", {"model": "new"}),
        ]
