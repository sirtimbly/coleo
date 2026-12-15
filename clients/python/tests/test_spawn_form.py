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


async def run(monkeypatch, answers, *flags, agents=None, arms=None):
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
                                   "--workdir", "/project", arms=[{"id": "ada", "status": "stopped"}])
    assert code == 0 and "Arm template" not in text
    assert len(writes) == 1 and writes[0][0] == "/api/arms/ada/spawn"
    assert writes[0][1]["workdir"] == "/project" and writes[0][1]["model"] == "m"


async def test_no_compatible_host(monkeypatch):
    with pytest.raises(ValueError, match="coleo agent start"):
        await run(monkeypatch, "", agents=[])


@pytest.mark.parametrize("flag", ["--json", "--no-input"])
async def test_automation_never_prompts(monkeypatch, flag):
    code, text, writes = await run(monkeypatch, "", flag, agents=[])
    assert code == 0 and len(writes) == 2 and "Spawn an arm" not in text
