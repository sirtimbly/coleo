"""Rich prompts for flat API inputs. Commands own discovery and submission."""
import sys
from dataclasses import dataclass

from rich.prompt import Confirm, Prompt
from rich.text import Text

from .presentation import clean
from .remote_common import nonblank


def form_flags(parser):
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument("--interactive", action="store_true", help="Prompt for fields not supplied by flags")
    mode.add_argument("--no-input", action="store_true", help="Never prompt")


def use_form(options, output, *, bare):
    terminal = not output.json and sys.stdin.isatty() and output.stdout.isatty()
    if options.interactive and not terminal:
        raise ValueError("--interactive requires a terminal without --json")
    return terminal and not options.no_input and (bare or options.interactive)


@dataclass(frozen=True)
class Field:
    key: str
    label: str
    flag: str | None = None
    short: str | None = None

    @property
    def dest(self):
        return self.flag or self.key

    def add_flag(self, parser, schema):
        flags = ["--" + self.dest.replace("_", "-")]
        if self.short:
            flags.append(self.short)
        parser.add_argument(*flags, type=nonblank, choices=schema["properties"][self.key].get("enum"),
                            help=self.label)


class Form:
    def __init__(self, console, schema):
        self.console = console
        self.schema = schema

    def ask(self, field, *, default=None, choices=None, hint=None):
        spec = self.schema["properties"][field.key]
        label = Text(field.label, style="bold")
        if hint:
            label.append(f" ({clean(hint)})", style="dim")
        if choices is not None:
            for i, (_, title) in enumerate(choices, 1):
                self.console.print(Text(f"  {i}. {clean(title)}"))
            index = Prompt.ask(label, console=self.console, default="1",
                               choices=[str(i + 1) for i in range(len(choices))], show_choices=False)
            value = choices[int(index) - 1][0]
        else:
            while True:
                value = Prompt.ask(label, console=self.console, default=default or "", show_default=bool(default)).strip()
                if not value and field.key not in self.schema.get("required", []):
                    return None
                if len(value) >= spec.get("minLength", 1):
                    break
                self.console.print(f"Enter a value for {field.label}.", style="yellow")
        if value is None and field.key in self.schema.get("required", []):
            raise ValueError(f"{field.label} is required")
        return value

    def confirm(self, label, default=False):
        return Confirm.ask(label, default=default, console=self.console)

    def pick(self, field, choices, preferred=None):
        """Pick a wire ID from a searchable list without dumping a large catalog."""
        choices = sorted(choices, key=lambda choice: choice[0] != preferred)
        matches = choices
        start, size = 0, 12
        while True:
            page = matches[start:start + size]
            self.console.print(Text(f"{field.label} · {start + 1}–{start + len(page)} of {len(matches)}", style="bold"))
            for i, (_, title) in enumerate(page, 1):
                self.console.print(Text(f"  {i}. {clean(title)}"))
            hint = "Number or search text · / resets"
            if len(matches) > size:
                hint += " · > next · < previous"
            answer = Prompt.ask(hint, default="1", console=self.console).strip()
            if answer in (">", "<"):
                offset = start + (size if answer == ">" else -size)
                if 0 <= offset < len(matches):
                    start = offset
                continue
            if answer.isdecimal():
                if answer in {str(i) for i in range(1, len(page) + 1)}:
                    return page[int(answer) - 1][0]
                self.console.print("Choose a number from the displayed list.", style="yellow")
                continue
            query = answer.removeprefix("/").casefold()
            filtered = [item for item in choices if query in item[1].casefold()]
            if filtered:
                matches, start = filtered, 0
            else:
                self.console.print("No matches. Try another name or ID.", style="yellow")
