"""Textual arm controls. Discovery uses the same selected-host catalog as arms spawn."""
from rich.text import Text
from textual import on, work
from textual.containers import Horizontal, VerticalScroll
from textual.screen import ModalScreen
from textual.widgets import Button, Checkbox, Input, Label, Select, Static, TextArea

from .api import ApiError
from .presentation import clean
from .remote_common import records
from .remote_names import name
from .spawn_form import SCHEMA, arm_hosts, catalog_choices, model_catalog


class ArmDialog(ModalScreen):
    BINDINGS = [("escape", "cancel", "Cancel")]
    DEFAULT_CSS = """
    ArmDialog { align: center middle; }
    ArmDialog VerticalScroll {
        width: 74; max-width: 96%; height: auto; max-height: 96%;
        background: $surface; border: round $accent; padding: 0 2;
    }
    ArmDialog Label { color: $text-muted; margin-top: 0; }
    ArmDialog VerticalScroll > Horizontal { height: 3; align: right middle; }
    SpawnDialog SelectCurrent { background: $boost; height: 1; }
    SpawnDialog .notice { margin-top: 1; }
    ArmDialog Button { margin-left: 1; min-width: 10; }
    ArmDialog TextArea { height: 5; }
    ArmDialog .notice { height: auto; color: $warning; }
    """

    @on(Button.Pressed, "#arm-cancel")
    def action_cancel(self):
        self.dismiss(None)


class PromptDialog(ArmDialog):
    def __init__(self, arm, interrupt):
        super().__init__()
        self.arm, self.interrupt = arm, interrupt

    def compose(self):
        with VerticalScroll() as box:
            box.border_title = Text(f"Message · {clean(self.arm['id'])}")
            yield TextArea(placeholder="What should this arm do?", id="arm-message")
            yield Checkbox("Interrupt current work first", self.interrupt, id="arm-interrupt")
            with Horizontal():
                yield Button("Cancel", id="arm-cancel")
                yield Button("Send", id="arm-send", variant="primary", disabled=True)

    @on(TextArea.Changed)
    def changed(self, event):
        self.query_one("#arm-send").disabled = not event.text_area.text.strip()

    @on(Button.Pressed, "#arm-send")
    def send(self):
        self.dismiss(dict(prompt=self.query_one(TextArea).text.strip(), interrupt=self.query_one(Checkbox).value))


class SpawnDialog(ArmDialog):
    """New arm or restart of a stopped profile, without changing stored defaults."""

    def __init__(self, api, arm=None, existing=()):
        super().__init__()
        self.api, self.arm = api, arm
        self.existing = set(existing)
        self.templates = {}
        self.providers = {}
        self.host_id = None
        self.discovering = True
        self.manual = False

    def compose(self):
        with VerticalScroll() as box:
            box.border_title = Text(f"Start · {clean(self.arm['id'])}" if self.arm else "Spawn an arm")
            if not self.arm:
                yield Label("Arm name")
                yield Input(value=name(), id="spawn-name", compact=True)
                yield Label("Template")
                yield Select([], prompt="Server defaults", id="spawn-template", compact=True)
            yield Label("Arm host")
            yield Select([], prompt="Choose a connected host", id="spawn-host", compact=True)
            yield Label("Provider")
            yield Select([], prompt="Use default", id="spawn-provider", compact=True)
            yield Input(placeholder="Provider ID or blank for default", id="manual-provider", compact=True)
            yield Label("Model")
            yield Select([], prompt="Use default", id="spawn-model", compact=True)
            yield Input(placeholder="Model ID or blank for default", id="manual-model", compact=True)
            yield Label("Working directory on host")
            yield Input(placeholder=(self.arm or {}).get("workdir") or "Server default", id="spawn-workdir", compact=True)
            yield Label("Initial task (optional)")
            yield Input(id="spawn-task", compact=True)
            yield Static("Checking hosts…", id="spawn-notice", classes="notice", markup=False)
            with Horizontal():
                yield Button("Reload", id="spawn-reload")
                yield Button("Cancel", id="arm-cancel")
                yield Button("Start" if self.arm else "Spawn", id="spawn-submit", disabled=True, variant="primary")

    def on_mount(self):
        self.set_manual(False)
        self.discover()

    def set_manual(self, enabled):
        self.manual = enabled
        for key in ("provider", "model"):
            self.field(key).display = not enabled
            widget = self.query_one("#manual-" + key, Input)
            widget.display = enabled
            widget.value = ""

    def field(self, key):
        return self.query_one("#spawn-" + key, Select)

    def value(self, key):
        value = self.field(key).value
        return None if value is Select.BLANK else value

    def set_choices(self, key, choices, selected=None):
        field = self.field(key)
        with field.prevent(Select.Changed):
            field.set_options([(Text(clean(label)), value) for value, label in choices])
            field.value = selected if selected in dict(choices) else Select.BLANK
            field.disabled = not choices

    def notice(self, message):
        self.query_one("#spawn-notice", Static).update(clean(message))

    @on(Button.Pressed, "#spawn-reload")
    @work(exclusive=True, group="discover")
    async def discover(self):
        self.discovering = True
        self.host_id = None
        self.validate_form()
        self.field("host").disabled = True
        self.notice("Checking hosts…")
        try:
            hosts = await arm_hosts(self.api)
            if not self.arm:
                response = await self.api.request("/api/arms/templates")
                supported = SCHEMA["properties"]["harness"]["enum"]
                self.templates = {t["id"]: t for t in records(response, "templates")
                                  if t.get("id") and (not t.get("harness") or t["harness"] in supported)}
                choices = [(key, f"{t.get('name') or key} · {t.get('description', '')}")
                           for key, t in self.templates.items()]
                self.set_choices("template", choices, self.value("template"))
            preferred = self.value("host") or (self.arm or {}).get("agentId")
            self.set_choices("host", hosts, preferred if preferred in dict(hosts) else hosts[0][0])
            self.change_host()
        except ValueError as exc:
            self.notice(exc)

    @on(Select.Changed, "#spawn-host")
    def change_host(self):
        self.host_id = host = self.value("host")
        self.providers = {}
        self.discovering = True
        self.set_manual(False)
        self.set_choices("provider", [])
        self.set_choices("model", [])
        self.validate_form()
        if host:
            self.notice("Loading models from host…")
            self.fetch_models(host)
        else:
            self.notice("Choose a host.")

    @work(exclusive=True, group="host-models")
    async def fetch_models(self, host):
        try:
            providers = await model_catalog(self.api, host)
        except ValueError as exc:
            if host == self.host_id:
                if isinstance(exc, ApiError) and exc.status == 409:
                    self.set_manual(True)
                    self.discovering = False
                    self.validate_form()
                else:
                    self.notice(f"{exc} · Reload or choose another host.")
            return
        if host != self.host_id:
            return
        self.providers = providers
        self.discovering = False
        self.apply_defaults()

    @on(Select.Changed, "#spawn-template")
    def apply_defaults(self):
        if self.discovering or self.manual:
            return
        defaults = self.arm or self.templates.get(self.value("template"), {})
        self.set_choices("provider", catalog_choices(self.providers.values()), defaults.get("provider"))
        self.set_models(defaults.get("model"))

    @on(Select.Changed, "#spawn-provider")
    def change_provider(self):
        self.set_models()

    def set_models(self, preferred=None):
        models = self.providers.get(self.value("provider"), {}).get("models", [])
        self.set_choices("model", catalog_choices(models), preferred)
        self.validate_form()

    @on(Input.Changed, "#spawn-name")
    @on(Input.Changed, "#manual-provider, #manual-model")
    @on(Select.Changed, "#spawn-model")
    def validate_form(self):
        submit = self.query_one("#spawn-submit")
        submit.disabled = True
        if self.discovering:
            return
        if not self.arm:
            identifier = self.query_one("#spawn-name", Input).value.strip()
            if not identifier or identifier in self.existing:
                self.notice("Choose a different name. This arm already exists." if identifier else "Enter an arm name.")
                return
        if self.manual:
            values = [self.query_one("#manual-" + key, Input).value.strip() for key in ("provider", "model")]
            submit.disabled = any(values) and not all(values)
            self.notice("Older host: enter both IDs manually or leave both blank for defaults.")
            return
        if not self.providers:
            self.notice("No enabled models. Connect a provider on this host, then reload.")
            return
        provider, model = self.value("provider"), self.value("model")
        defaults = self.arm or self.templates.get(self.value("template"), {})
        if not provider and defaults.get("provider"):
            saved_models = self.providers.get(defaults["provider"], {}).get("models", [])
            if not saved_models or defaults.get("model") not in {m["id"] for m in saved_models}:
                self.notice("Saved model unavailable here. Choose a provider and model.")
                return
        if provider and provider not in self.providers:
            self.notice("Choose a provider on this host.")
            return
        if provider and model not in {m["id"] for m in self.providers[provider]["models"]}:
            self.notice("Choose a model for this provider.")
            return
        self.notice("" if provider else "Using saved settings or server defaults.")
        submit.disabled = False

    @on(Button.Pressed, "#spawn-submit")
    def submit(self):
        self.validate_form()
        if self.query_one("#spawn-submit").disabled:
            return
        body = dict(agentId=self.host_id, preferAgent=True, allowLocalFallback=False)
        if not self.arm:
            body["name"] = self.query_one("#spawn-name", Input).value.strip()
            if template := self.value("template"):
                body["template"] = template
        if self.manual:
            for key in ("provider", "model"):
                if value := self.query_one("#manual-" + key, Input).value.strip():
                    body[key] = value
        elif provider := self.value("provider"):
            body.update(provider=provider, model=self.value("model"))
        for key, target in (("workdir", "workdir"), ("task", "initialPrompt")):
            if value := self.query_one("#spawn-" + key, Input).value.strip():
                body[target] = value
        self.dismiss(body)
