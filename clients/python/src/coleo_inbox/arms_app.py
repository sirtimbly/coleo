"""Live arm fleet and per-session inspector for the Textual workbench."""
from functools import partial

from rich.text import Text
from textual import on, work
from textual.containers import Horizontal, Vertical, VerticalScroll
from textual.widgets import Button, Input, OptionList, Select, Static
from textual.widgets.option_list import Option

from . import arm_views as views
from .arm_dialogs import PromptDialog, SpawnDialog
from .arms_cli import arm_path, remove_arm
from .hosts_app import FleetForm
from .presentation import clean
from .remote_common import checked, records

SECTIONS = {"todos": "Progress", "messages": "Messages", "activity": "Activity", "launch-usage": "Usage"}
CONTROLS = {"spawn": "New", "start": "Start", "prompt": "Message", "pause": "Pause", "resume": "Resume",
            "recover": "Recover", "mark-stuck": "Mark stuck", "edit": "Edit", "kill": "Kill", "delete": "Delete"}
WARNINGS = {
    "kill": "Stop the session and release its claims. The profile will remain.",
    "delete": "Permanently remove this stopped arm profile.",
    "recover": "Try to reattach the session. A new runtime may start if reattachment fails.",
    "mark-stuck": "Ask the brain to check this arm for recovery.",
}


class ArmsPane(Vertical):
    BINDINGS = [
        ("n", "command('spawn')", "Spawn"), ("m", "command('prompt')", "Message"),
        ("x", "command('kill')", "Kill"), ("slash", "search", "Find"), ("r", "refresh", "Refresh"),
        ("j", "move(1)", "Next"), ("k", "move(-1)", "Previous"), ("h", "back", "List"),
        ("l", "inspect", "Inspect"), ("escape", "back", "Back"), ("i", "interrupt", "Interrupt"),
        ("s", "command('mark-stuck')", "Mark stuck"), ("d", "command('delete')", "Delete"),
        ("e", "command('edit')", "Edit"), ("p", "toggle_pause", "Pause / resume"),
        ("1", "section('todos')", "Progress"), ("2", "section('messages')", "Messages"),
        ("3", "section('activity')", "Activity"), ("4", "section('launch-usage')", "Usage"),
        ("y", "copy", "Copy details"), ("question_mark", "help", "Keys"),
        ("ctrl+r", "refresh", "Refresh"), ("q", "close", "Close arms"),
        ("a", "command('start')", "Start"), ("u", "command('recover')", "Recover"),
    ]
    DEFAULT_CSS = """
    ArmsPane { height: 1fr; }
    ArmsPane Horizontal { height: auto; }
    #arm-tools { height: 3; align-vertical: middle; }
    #arm-search { width: 1fr; }
    #arm-filter { width: 20; }
    #arm-tools Button { min-width: 8; }
    #arm-summary, #arm-status { height: auto; max-height: 3; padding: 0 1; color: $text-muted; }
    #arm-body { height: 1fr; }
    #arm-list { width: 34%; height: 1fr; border: none; padding: 0; background: $background; }
    #arm-list > .option-list--option { padding: 0 1; }
    #arm-inspector { background: $surface; height: 1fr; padding: 0 1; width: 1fr; }
    #arm-title { height: auto; max-height: 4; }
    #arm-sections, #arm-controls { height: 1; overflow-x: auto; overflow-y: hidden; }
    #arm-sections Button, #arm-controls Button { min-width: 0; width: auto; padding: 0 1; }
    #arm-scroll { height: 1fr; margin-top: 1; }
    #arm-detail { height: auto; }
    ArmsPane.narrow #arm-list { width: 1fr; }
    ArmsPane.narrow #arm-inspector, ArmsPane.narrow.inspecting #arm-list { display: none; }
    ArmsPane.narrow.inspecting #arm-inspector { display: block; }
    ArmsPane.narrow #arm-tools Button { min-width: 7; padding: 0 1; }
    ArmsPane.narrow #arm-filter { width: 17; }
    """

    def __init__(self, api, live=True, **kwargs):
        super().__init__(**kwargs)
        self.api, self.live = api, live
        self.arms = {}
        self.selected = None
        self.section = "todos"
        self.busy = self.fetching = self.interrupt = False
        self.detail_key = self.pending = None
        self.last_rows = None
        self.detail = Text()
        self.notice = ""

    def compose(self):
        with Horizontal(id="arm-tools"):
            yield Input(placeholder="Search arms, tasks, hosts or models", id="arm-search")
            yield Select([(label, key) for key, label in (("all", "All arms"), ("active", "Active"),
                         ("attention", "Needs attention"), ("stopped", "Stopped"), ("paused", "Paused"))],
                         allow_blank=False, value="all", id="arm-filter")
            yield Button("+ Spawn", id="arm-spawn", variant="primary")
            yield Button("Refresh", id="arm-refresh")
        yield Static("Loading arms…", id="arm-summary", markup=False)
        with Horizontal(id="arm-body"):
            yield OptionList(id="arm-list", markup=False)
            with Vertical(id="arm-inspector"):
                yield Static("", id="arm-title", markup=False)
                with Horizontal(id="arm-sections"):
                    for key, label in SECTIONS.items():
                        yield Button(label, id="view-" + key, compact=True)
                with VerticalScroll(id="arm-scroll"):
                    yield Static("", id="arm-detail", markup=False)
        with Horizontal(id="arm-controls"):
            for key, label in CONTROLS.items():
                if key != "spawn":
                    yield Button(label, id="arm-" + key, compact=True, disabled=True,
                                 variant="error" if key in ("kill", "delete") else "default")
        yield Static("", id="arm-status", markup=False)

    def on_mount(self):
        self.action_refresh()
        if self.live:
            self.set_interval(5, self.poll)

    def on_resize(self, event):
        self.set_class(event.size.width < 90, "narrow")

    def poll(self):
        if self.app.active_pane is self and self.app.screen is self.screen and not self.fetching and not self.busy:
            self.load_fleet()

    def status(self, text=""):
        self.query_one("#arm-status", Static).update(clean(text or self.notice or
            "Enter inspect · Esc list · 1–4 views · ? shortcuts"))

    def action_refresh(self):
        if not self.busy:
            self.notice = ""
            self.status("Refreshing…")
            self.load_fleet()

    async def action_close(self):
        if not self.busy:
            if len(self.app.documents) > 1:
                await self.app.action_close_document()
            else:
                self.app.exit()

    @work(exclusive=True, group="arms-list")
    async def load_fleet(self, select=None):
        self.fetching = True
        try:
            rows = records(await self.api.request("/api/arms", params={"includeAll": "true"}), "arms")
            self.arms = {a["id"]: a for a in rows if a.get("id") and a.get("status")}
            if select in self.arms:
                self.selected = select
                self.query_one("#arm-search", Input).value = ""
                self.query_one("#arm-filter", Select).value = "all"
            self.render_list(refresh=True)
            self.status()
        except ValueError as exc:
            self.status(f"Fleet unavailable · {exc} · R to retry")
        finally:
            self.fetching = False

    @on(Input.Changed, "#arm-search")
    @on(Select.Changed, "#arm-filter")
    def filter_changed(self):
        self.render_list()

    def render_list(self, *, refresh=False):
        search = self.query_one("#arm-search", Input).value.strip().casefold()
        mode = self.query_one("#arm-filter", Select).value
        rows = []
        attention = stopped = 0
        for arm in self.arms.values():
            state = arm["status"]
            needs_help = state in ("error", "planning_blocked") or (arm.get("runtime") or {}).get("state") in ("hung", "recoverable")
            attention += needs_help
            stopped += state == "stopped"
            if mode == "attention" and not needs_help or mode == "active" and state == "stopped":
                continue
            if mode in ("paused", "stopped") and state != mode:
                continue
            fields = ("id", "name", "host", "agentId", "model", "provider", "status", "workdir")
            if search in " ".join(str(v or "") for v in [views.assignment(arm), *(arm.get(k) for k in fields)]).casefold():
                rows.append(arm)
        rows.sort(key=lambda a: a["status"] == "stopped")
        total = len(self.arms)
        summary = f"{len(rows)}/{total} arms  ·  {total-stopped} active  ·  {attention} need attention  ·  {stopped} stopped"
        if not rows:
            summary = "No matching arms · Clear search or filters." if total else "No arms yet · Press N to spawn one."
        self.query_one("#arm-summary", Static).update(summary)
        listing = self.query_one("#arm-list", OptionList)
        ids = [a["id"] for a in rows]
        index = ids.index(self.selected) if self.selected in ids else 0
        entries = [(a["id"], views.arm_row(a)) for a in rows]
        with listing.prevent(OptionList.OptionHighlighted):
            if entries != self.last_rows:
                listing.clear_options()
                listing.add_options(Option(text, id=key) for key, text in entries)
                self.last_rows = entries
            listing.highlighted = index if rows else None
        self.selected = ids[index] if rows else None
        self.show_arm(refresh)

    @on(OptionList.OptionHighlighted, "#arm-list")
    def highlight(self, event):
        if event.option.id in self.arms and event.option.id != self.selected:
            self.selected = event.option.id
            self.notice = ""
            self.status()
            self.show_arm()

    def allowed(self):
        arm = self.arms.get(self.selected)
        if not arm:
            return {"spawn"}
        actions = {"spawn", "edit"}
        runtime = arm.get("runtime") or {}
        if runtime.get("canRecover") and runtime.get("state") in ("hung", "recoverable", "stopped"):
            actions.add("recover")
        if arm["status"] == "stopped":
            return actions | {"start", "delete"}
        if arm["status"] == "error" or (arm["status"] == "starting" and not runtime.get("hasRuntime")):
            actions.add("start")
        if arm["status"] != "planning_blocked" and not arm.get("recoveryRequestedAt"):
            actions.add("mark-stuck")
        return actions | {"prompt", "kill", "resume" if arm["status"] == "paused" else "pause"}

    def update_controls(self):
        allowed = self.allowed()
        for key in CONTROLS:
            button = self.query_one("#arm-" + key, Button)
            button.display = key in allowed
            button.disabled = self.busy or key not in allowed

    def show_arm(self, refresh=False):
        self.update_controls()
        arm = self.arms.get(self.selected)
        self.query_one("#arm-title", Static).update(views.overview(arm) if arm else "")
        for key in SECTIONS:
            self.query_one("#view-" + key, Button).variant = "primary" if key == self.section else "default"
        key = (self.selected, self.section, arm.get("sessionId") if arm else None, arm and arm["status"] == "stopped")
        changed = key != self.detail_key
        if not arm:
            self.remove_class("inspecting")
        if changed:
            self.detail_key = key
            self.query_one("#arm-scroll").scroll_home(animate=False)
            self.display_detail(Text("Loading…" if arm else "Select an arm."), reset=True)
        if arm and (changed or refresh) and key != self.pending:
            self.pending = key
            self.load_detail(key, arm, changed)

    @work(exclusive=True, group="arm-detail")
    async def load_detail(self, key, arm, changed):
        identifier, section, _, stopped = key
        try:
            if stopped and section in ("messages", "todos"):
                payload = {"message": "Session stopped. See Activity for recent events."}
            else:
                params = {"limit": 50} if section in ("messages", "activity") else None
                payload = checked(await self.api.request(f"{arm_path(identifier)}/{section}", params=params))
            if self.detail_key != key:
                return
            if section == "todos":
                text = views.progress(arm, payload)
            elif section == "messages":
                text = views.messages(payload)
            elif section == "activity":
                text = views.activity(payload)
            else:
                text = views.usage(arm, payload)
            self.display_detail(text, reset=changed)
        except ValueError as exc:
            if self.detail_key == key:
                error = Text(clean(exc), style="yellow")
                if section == "todos":
                    error.append("\n\n").append(views.progress(arm, {}))
                self.display_detail(error)
        finally:
            if self.pending == key:
                self.pending = None

    def display_detail(self, text, reset=False):
        if text == self.detail and not reset:
            return
        self.detail = text
        scroll = self.query_one("#arm-scroll", VerticalScroll)
        follow = reset or scroll.scroll_y >= scroll.max_scroll_y - 1
        self.query_one("#arm-detail", Static).update(text)
        if self.section == "messages" and follow:
            self.call_after_refresh(scroll.scroll_end, animate=False)

    @on(Input.Submitted, "#arm-search")
    def search_done(self):
        self.query_one("#arm-list").focus()

    def action_search(self):
        self.remove_class("inspecting")
        self.query_one("#arm-search").focus()

    def action_back(self):
        self.remove_class("inspecting")
        self.search_done()

    def action_move(self, direction):
        listing = self.query_one("#arm-list", OptionList)
        if listing.option_count:
            listing.highlighted = max(0, min(listing.option_count - 1, (listing.highlighted or 0) + direction))

    @on(OptionList.OptionSelected, "#arm-list")
    def action_inspect(self):
        if self.selected:
            self.add_class("inspecting")
            self.query_one("#arm-scroll").focus()

    def action_section(self, section):
        self.section = section
        self.show_arm()
        self.action_inspect()

    def action_copy(self):
        self.app.copy_to_clipboard(self.detail.plain)
        self.status("Copied details")

    def action_interrupt(self):
        self.interrupt = not self.interrupt
        self.status("Interrupt before message: " + ("on" if self.interrupt else "off"))

    def action_help(self):
        self.notice = ("J/K select · / find · Enter inspect · Esc list · Y copy · R refresh · N spawn · A start · "
                       "U recover · E edit · M message · I interrupt · P pause/resume · S mark stuck · X kill · D delete · Q close")
        self.status()

    def action_toggle_pause(self):
        self.action_command("resume" if "resume" in self.allowed() else "pause")

    @on(Button.Pressed)
    def button(self, event):
        key = event.button.id
        if key == "arm-refresh":
            self.action_refresh()
        elif key.startswith("view-"):
            self.action_section(key[5:])
        else:
            self.action_command(key[4:])

    def action_command(self, command):
        if self.busy or command not in self.allowed():
            return
        arm = self.arms.get(self.selected) if command != "spawn" else None
        callback = partial(self.confirmed, command, arm)
        if command in ("spawn", "start"):
            self.app.push_screen(SpawnDialog(self.api, arm, self.arms), callback)
        elif command == "prompt":
            self.app.push_screen(PromptDialog(arm, self.interrupt), callback)
        elif command == "edit":
            fields = [(key, key.title(), arm.get(key)) for key in ("name", "provider", "model")]
            self.app.push_screen(FleetForm(f"Edit {arm['id']}", fields, "Model changes apply on next start."), callback)
        elif command in WARNINGS:
            self.app.push_screen(FleetForm(f"{CONTROLS[command]} {arm['id']}?", warning=WARNINGS[command]), callback)
        else:
            callback({})

    def confirmed(self, command, arm, body):
        if body is None or self.busy or not self.is_mounted:
            return
        identifier = arm["id"] if arm else body["name"]
        if command == "edit":
            body = {k: v.strip() for k, v in body.items() if v.strip() != (arm.get(k) or "")}
            if not body or not all(body.values()):
                self.status("No changes saved. Edited fields must not be blank.")
                return
        self.busy = True
        self.update_controls()
        self.status(f"{CONTROLS[command]} · {identifier}…")
        self.perform(command, identifier, body)

    @work(group="arm-write")
    async def perform(self, command, identifier, body):
        path = arm_path(identifier)
        select = None
        try:
            if command == "spawn":
                current = records(await self.api.request("/api/arms", params={"includeAll": "true"}), "arms")
                if any(a.get("id") == identifier for a in current):
                    raise ValueError("This name already exists. Select the stopped arm and choose Start.")
            if command == "delete":
                result = await remove_arm(self.api, identifier)
            elif command == "edit":
                result = checked(await self.api.request(path, body, method="PATCH"))
            else:
                operation = "spawn" if command == "start" else command
                result = checked(await self.api.request(f"{path}/{operation}", body))
            if any(result.get(k) is False for k in ("success", "ok", "spawned", "killed", "recovered")):
                raise ValueError(result.get("message") or "Server did not confirm the action")
            self.notice = f"{CONTROLS[command]} · {identifier} · done"
            if command in ("spawn", "start"):
                select = identifier
                self.section = "todos"
            if command == "prompt":
                self.interrupt = False
        except ValueError as exc:
            self.notice = f"{CONTROLS[command]} · {identifier}: {exc}"
        finally:
            self.busy = False
            if self.is_mounted:
                self.update_controls()
                self.status()
                self.load_fleet(select)
