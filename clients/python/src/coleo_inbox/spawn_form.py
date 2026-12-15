"""Form template for creating an arm or starting an existing profile."""
import json
from importlib.resources import files

from rich.text import Text

from .api import ApiError
from .cli_forms import Field, Form
from .presentation import clean
from .remote_common import encoded, records
from .remote_names import name

SCHEMA = json.loads(files(__package__).joinpath("spawn-inputs.json").read_text())
PROVIDER = Field("provider", "Provider")
MODEL = Field("model", "Model")
FIELDS = (
    Field("name", "Arm name", short="-n"),
    Field("template", "Arm template"),
    Field("agentId", "Arm host", "agent_id", "--agent"),
    Field("harness", "Harness"),
    Field("workdir", "Working directory on the arm host", short="-w"),
    PROVIDER,
    MODEL,
    Field("initialPrompt", "Initial task", "prompt", "-p"),
)


def spawn_flags(parser):
    for field in FIELDS:
        field.add_flag(parser, SCHEMA)


def catalog_choices(items):
    choices = []
    for item in items:
        identifier = item["id"]
        label = item.get("name") or identifier
        choices.append((identifier, label if label == identifier else f"{label} · {identifier}"))
    return choices


async def arm_hosts(api):
    supported = SCHEMA["properties"]["harness"]["enum"]
    agents = records(await api.request("/api/agents"), "agents")
    hosts = [(a["agentId"], f"{a.get('hostname', 'Host')} · {a['agentId']}") for a in agents
             if a.get("agentId") and any(h in (a.get("capabilities") or []) for h in supported)]
    if not hosts:
        raise ValueError("No compatible arm host connected. Run `coleo agent start` on the target machine.")
    return hosts


async def model_catalog(api, agent_id, model=None):
    catalog = await api.request(f"/api/opencode/agents/{encoded(agent_id)}/providers")
    available = {}
    for provider in records(catalog, "providers"):
        if provider.get("connected") is False or not provider.get("id"):
            continue
        models = [m for m in records(provider, "models") if m.get("id") and (not model or m["id"] == model)]
        if models:
            available[provider["id"]] = {**provider, "models": models}
    return available


async def choose_model(api, form, options, defaults):
    if options.provider and options.model:
        return
    if not options.provider and not options.model:
        pair = " / ".join(defaults.get(k) or "default" for k in ("provider", "model"))
        form.console.print(Text(f"Provider / model: {clean(pair)}"))
        if not form.confirm("Choose a provider and model from this host?"):
            return

    form.console.print("Loading providers and models from the arm host…", style="dim")
    try:
        available = await model_catalog(api, options.agent_id, options.model)
    except ApiError as exc:
        if exc.status not in (409, 502, 503, 504):
            raise
        form.console.print(Text(f"Host catalog unavailable: {clean(exc)}. Enter IDs manually.", style="yellow"))
        for field in (PROVIDER, MODEL):
            if not getattr(options, field.dest):
                hint = defaults.get(field.key) or "server default"
                setattr(options, field.dest, form.ask(field, hint=hint))
        return

    if options.provider and options.provider not in available:
        raise ValueError(f"No enabled models for provider {options.provider} on this arm host")
    if not available:
        if options.model:
            raise ValueError(f"No connected provider offers {options.model} on this arm host")
        raise ValueError("No models available. Connect a provider on this arm host or choose another host.")
    if not options.provider:
        options.provider = form.pick(PROVIDER, catalog_choices(available.values()), defaults.get("provider"))
    if not options.model:
        models = available[options.provider]["models"]
        preferred = defaults.get("model") if options.provider == defaults.get("provider") else None
        options.model = form.pick(MODEL, catalog_choices(models), preferred)


async def fill_spawn(api, console, options, arms):
    form = Form(console, SCHEMA)
    console.print("Spawn an arm", style="bold")
    console.print("Enter accepts a suggestion or skips an optional field. Ctrl+C cancels.", style="dim")
    supported = SCHEMA["properties"]["harness"]["enum"]
    hosts = await arm_hosts(api)
    if options.agent_id and options.agent_id not in dict(hosts):
        raise ValueError("Selected agent is not connected or does not support the harness")

    existing = None
    defaults = {}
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
        elif key == "provider":
            await choose_model(api, form, options, defaults)
            continue
        elif key == "model":
            continue
        elif value is None:
            hint = "optional" if key == "initialPrompt" else defaults.get(key) or "server default"
            value = form.ask(field, hint=hint)
        setattr(options, field.dest, value)

    console.print("Review arm", style="bold")
    for field in FIELDS:
        value = getattr(options, field.dest) or defaults.get(field.key)
        if value:
            console.print(Text(f"  {field.label}: {clean(value)}"))
    return form.confirm("Start existing arm?" if existing else "Create and start arm?", default=True)
