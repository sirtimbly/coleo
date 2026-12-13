"""Native task/bug card editor using the shared card-action API."""
from uuid import uuid4

from textual import on, work
from textual.containers import Horizontal, VerticalScroll
from textual.screen import ModalScreen
from textual.widgets import Button, Input, Label, Select, Static, TextArea

from .modules import MODULES, record_title
from .presentation import clean


class ResourceEditor(ModalScreen):
    BINDINGS = [("escape", "cancel", "Cancel")]
    DEFAULT_CSS = """
    ResourceEditor { align: center middle; }
    #resource-editor { width: 76; max-width: 95%; height: auto; max-height: 95%; padding: 1 2; border: solid $accent; background: $surface; }
    #resource-editor Label { margin-top: 1; }
    #edit-description { height: 8; }
    #resource-editor Horizontal { height: 3; margin-top: 1; }
    #edit-error { height: auto; color: $error; }
    """

    def __init__(self, api, module, record):
        super().__init__()
        self.api, self.module, self.record = api, module, record
        self.saving = False
        self.client_action_id = str(uuid4())

    def compose(self):
        priorities = ("critical", "high", "normal" if self.module == "tasks" else "medium", "low")
        with VerticalScroll(id="resource-editor"):
            yield Static(f"Edit {self.module[:-1]} as card", markup=False)
            yield Label("Title")
            yield Input(value=record_title(self.record), max_length=500, id="edit-title")
            yield Label("Description")
            yield TextArea(self.record.get("description") or "", id="edit-description")
            yield Label("Status")
            yield Select([(s.replace("_", " ").title(), s) for s in MODULES[self.module].statuses],
                         value=self.record["status"], allow_blank=False, id="edit-status")
            yield Label("Priority")
            yield Select([(p.title(), p) for p in priorities],
                         value=self.record.get("priority", priorities[2]), allow_blank=False, id="edit-priority")
            yield Static("", id="edit-error", markup=False)
            with Horizontal():
                yield Button("Save changes", id="edit-save", variant="primary")
                yield Button("Cancel", id="edit-cancel")

    @on(Button.Pressed, "#edit-cancel")
    def action_cancel(self):
        if not self.saving:
            self.dismiss(False)

    @on(Button.Pressed, "#edit-save")
    @work(exclusive=True, group="resource-save")
    async def save(self):
        if self.saving:
            return
        title = self.query_one("#edit-title", Input).value.strip()
        if not title:
            self.query_one("#edit-error", Static).update("A title is required.")
            self.query_one("#edit-title").focus()
            return
        self.saving = True
        self.query_one("#edit-save", Button).disabled = True
        self.query_one("#edit-cancel", Button).disabled = True
        kind = self.module[:-1]
        try:
            await self.api.request("/api/workbench/cards/actions", {
                "envelopeId": f"edit:{kind}:{self.record['id']}",
                "template": {"id": "workbench.resource-editor", "version": 2},
                "actionId": "save-resource", "verb": f"{kind}.update",
                "resource": {"kind": kind, "id": self.record["id"]},
                "expectedResourceVersion": self.record.get("updatedAt"),
                "clientActionId": self.client_action_id,
                "inputs": {
                    "title": title,
                    "description": self.query_one("#edit-description", TextArea).text,
                    "status": self.query_one("#edit-status", Select).value,
                    "priority": self.query_one("#edit-priority", Select).value,
                },
            })
            self.dismiss(True)
        except Exception as exc:
            self.query_one("#edit-error", Static).update(clean(exc))
        finally:
            self.saving = False
            self.query_one("#edit-save", Button).disabled = False
            self.query_one("#edit-cancel", Button).disabled = False
