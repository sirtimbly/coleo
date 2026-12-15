"""Form template for creating an arm or starting an existing profile."""
import json
from importlib.resources import files

from rich.text import Text

from .cli_forms import Field, Form
from .presentation import clean
from .remote_common import records
from .remote_names import name

SCHEMA = json.loads(files(__package__).joinpath("spawn-inputs.json").read_text())
FIELDS = (
    Field("name", "Arm name", short="-n"),
    Field("template", "Arm template"),
    Field("agentId", "Arm host", "agent_id", "--agent"),
    Field("harness", "Harness"),
    Field("workdir", "Working directory on the arm host", short="-w"),
    Field("provider", "Provider"),
    Field("model", "Model"),
    Field("initialPrompt", "Initial task", "prompt", "-p"),
)


def spawn_flags(parser):
    for field in FIELDS:
        field.add_flag(parser, SCHEMA)


async def fill_spawn(api, console, options, arms):
    form = Form(console, SCHEMA)
    console.print("Spawn an arm", style="bold")
    console.print("Enter accepts a suggestion or skips an optional field. Ctrl+C cancels.", style="dim")
    supported = SCHEMA["properties"]["harness"]["enum"]
    agents = records(await api.request("/api/agents"), "agents")
    hosts = [(a["agentId"], f"{a.get('hostname', 'Host')} · {a['agentId']}") for a in agents
             if a.get("agentId") and any(h in (a.get("capabilities") or []) for h in supported)]
    if not hosts:
        raise ValueError("No compatible arm host connected. Run `coleo agent start` on the target machine.")
    if options.agent_id and options.agent_id not in dict(hosts):
        raise ValueError("Selected agent is not connected or does not support the harness")

    existing = None
    defaults = {}
    customize = bool(options.provider or options.model)
    for field in FIELDS:
        key = field.key
        value = getattr(options, field.dest)
        if key == "name":
            value = value or form.ask(field, default=name())
            existing = next((arm for arm in arms if arm.get("id") == value), None)
            if existing:
                if existing.get("status") != "stopped" and not options.recover:
                    raise ValueError(f"Arm {value} already exists; kill it first or use --recover")
                if options.template:
                    raise ValueError("Templates apply only to new arms")
                defaults = existing
                console.print("Using the existing arm profile.", style="bold")
        elif key == "template":
            if existing:
                continue
            templates = records(await api.request("/api/arms/templates"), "templates")
            choices = [(t["id"], f"{t.get('name') or t['id']} · {t.get('description', '')}")
                       for t in templates if t.get("id") and (not t.get("harness") or t["harness"] in supported)]
            if not value and choices:
                value = form.ask(field, choices=[(None, "Server defaults"), *choices])
            if value:
                defaults = next((t for t in templates if value in (t.get("id"), t.get("name"))), None)
                if not defaults or defaults.get("id") not in dict(choices):
                    raise ValueError(f"Unknown or unsupported template: {value}")
        elif key == "agentId":
            if existing:
                hosts.sort(key=lambda host: host[0] != existing.get("agentId"))
            value = value or form.ask(field, choices=hosts)
        elif key == "harness":
            if not value and not defaults.get(key) and len(supported) > 1:
                value = form.ask(field, choices=[(h, h) for h in supported])
        elif value is None:
            if key == "provider" and not customize:
                pair = " / ".join(defaults.get(k) or "default" for k in ("provider", "model"))
                console.print(Text(f"Provider / model: {clean(pair)}"))
                customize = form.confirm("Override provider or model?")
            if key in ("provider", "model") and not customize:
                continue
            hint = "optional" if key == "initialPrompt" else defaults.get(key) or "server default"
            value = form.ask(field, hint=hint)
        setattr(options, field.dest, value)

    console.print("Review arm", style="bold")
    for field in FIELDS:
        value = getattr(options, field.dest) or defaults.get(field.key)
        if value:
            console.print(Text(f"  {field.label}: {clean(value)}"))
    return form.confirm("Start existing arm?" if existing else "Create and start arm?", default=True)
