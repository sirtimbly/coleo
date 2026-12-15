import io
import json
import sys

import httpx
import pytest

from coleo_inbox.api import Api
from coleo_inbox.remote_cli import run_remote


class Terminal(io.StringIO):
    def isatty(self):
        return True


async def run(monkeypatch, answers, *flags, agents=None, arms=None, catalog=None):
    monkeypatch.setattr(sys, "stdin", Terminal(answers))
    output = Terminal()
    writes = []
    data = {
        "/api/arms": {"arms": arms or []},
        "/api/agents": {"agents": agents if agents is not None else [
            {"agentId": "old", "capabilities": []},
            {"agentId": "worker", "hostname": "dev", "capabilities": ["opencode-api"]},
        ]},
        "/api/arms/templates": {"templates": [
            {"id": "review", "name": "Reviewer", "domain": "code", "provider": "acme", "model": "fast"},
        ]},
    }

    def handle(request):
        if request.method == "GET":
            if catalog is not None and request.url.path == "/api/opencode/agents/worker/providers":
                return catalog
            return httpx.Response(200, json=data[request.url.path])
        writes.append((request.url.path, json.loads(request.content)))
        return httpx.Response(200, json={"ok": True})

    api = Api("http://fixture", transport=httpx.MockTransport(handle))
    try:
        code = await run_remote(["arms", "spawn", *flags], api, output)
    finally:
        await api.close()
    return code, output.getvalue(), writes


async def test_bare_spawn_uses_live_choices_and_inherits_template(monkeypatch):
    code, text, writes = await run(monkeypatch, "ada\n9\n2\n\n/remote\nn\nreview changes\ny\n")
    assert "Domain" not in text
    assert code == 0 and "acme / fast" in text and "Reviewer" in text
    profile = {"name": "ada", "workdir": "/remote", "template": "review"}
    assert writes == [
        ("/api/arms", profile),
        ("/api/arms/ada/spawn", {**profile, "recover": False, "agentId": "worker",
                                 "preferAgent": True, "allowLocalFallback": False, "initialPrompt": "review changes"}),
    ]


@pytest.mark.parametrize("answers, status", [("", 130), ("\n\n\nn\n\nn\n", 0)])
async def test_cancel_before_writes(monkeypatch, answers, status):
    code, text, writes = await run(monkeypatch, answers, "--interactive", "--name", "ada")
    assert code == status and "Cancelled" in text and not writes


async def test_existing_profile_skips_create_and_preserves_flags(monkeypatch):
    code, text, writes = await run(monkeypatch, "\ny\np\nm\n\ny\n", "--interactive", "--name", "ada",
                                   "--workdir", "/project", arms=[{"id": "ada", "status": "stopped"}],
                                   catalog=httpx.Response(409, json={"error": "Update host"}))
    assert code == 0 and "Arm template" not in text and "Enter IDs manually" in text
    assert len(writes) == 1 and writes[0][0] == "/api/arms/ada/spawn"
    assert writes[0][1]["workdir"] == "/project" and writes[0][1]["model"] == "m"


def host_catalog():
    return httpx.Response(200, json={"providers": [
        {"id": "offline", "connected": False, "models": [{"id": "disabled"}]},
        {"id": "acme", "name": "Acme Labs", "models": [{"id": "acme-only"}]},
        {"id": "other", "name": "Other AI", "connected": True,
         "models": [{"id": f"model-{i}", "name": f"Model {i}"} for i in range(25)]},
    ]})


async def test_host_picker_searches_only_selected_provider_and_sends_ids(monkeypatch):
    code, text, writes = await run(monkeypatch, "ada\n2\n\n\ny\n2\nmodel-24\n1\n\ny\n", catalog=host_catalog())
    assert code == 0 and "Acme Labs" in text and "Other AI" in text and "Model 24" in text
    assert "offline" not in text and "acme-only" not in text
    assert len(writes) == 2
    for _, body in writes:
        assert body["provider"] == "other" and body["model"] == "model-24"


@pytest.mark.parametrize("flags, selection, expected", [
    (["--provider", "other"], ">\n2\n", "model-13"),
    (["--model", "model-3"], "1\n", "model-3"),
])
async def test_partial_flags_constrain_picker(monkeypatch, flags, selection, expected):
    code, text, writes = await run(monkeypatch, "\n\n\n" + selection + "\ny\n", "--interactive", "--name", "ada",
                                   *flags, catalog=host_catalog())
    assert code == 0 and "Acme Labs" not in text
    assert writes[0][1]["provider"] == "other" and writes[0][1]["model"] == expected


async def test_no_enabled_models_stops_before_create(monkeypatch):
    with pytest.raises(ValueError, match="No models available"):
        await run(monkeypatch, "ada\n\n\n\ny\n", catalog=httpx.Response(200, json={"providers": []}))


async def test_no_compatible_host(monkeypatch):
    with pytest.raises(ValueError, match="coleo agent start"):
        await run(monkeypatch, "", agents=[])


@pytest.mark.parametrize("flag", ["--json", "--no-input"])
async def test_automation_never_prompts(monkeypatch, flag):
    code, text, writes = await run(monkeypatch, "", flag, agents=[])
    assert code == 0 and len(writes) == 2 and "Spawn an arm" not in text
