"""Plain Rich renderables for the fleet list and selected runtime."""
from rich.text import Text

from .presentation import age, clean

COLORS = {"running": "green", "busy": "green", "idle": "cyan", "paused": "yellow",
          "error": "red", "starting": "yellow", "planning_blocked": "yellow", "stopped": "dim"}


def assignment(arm):
    return (arm.get("currentTaskSubject") or arm.get("currentBugTitle")
            or arm.get("currentTaskId") or arm.get("currentBugId"))


def arm_row(arm):
    status = arm["status"]
    row = Text(no_wrap=True, overflow="ellipsis")
    row.append("● ", COLORS.get(status, "dim"))
    row.append(clean(arm.get("name") or arm["id"]), "bold")
    row.append("  " + status.replace("_", " "), COLORS.get(status, "dim"))
    row.append("\n  " + clean(assignment(arm) or arm.get("model") or arm.get("host") or arm["id"]), "dim")
    return row


def overview(arm):
    runtime = arm.get("runtime") or {}
    result = Text(clean(arm.get("name") or arm["id"]), style="bold")
    result.append("  " + arm["status"].replace("_", " "), COLORS.get(arm["status"], "dim"))
    if runtime.get("state") and runtime["state"] != arm["status"]:
        result.append(" · " + clean(runtime["state"]), "yellow" if runtime["state"] == "hung" else "dim")
    result.append("\n" + clean(assignment(arm) or "No current assignment"), "default")
    budget = arm.get("contextBudget") or 0
    if budget:
        used = arm.get("currentContextUsed") or 0
        result.append(f"\nContext {used / budget:.0%} · {used:,} / {budget:,} tokens", "dim")
    return result


def progress(arm, payload):
    todos = payload.get("todos") or []
    done = sum(todo.get("status") == "completed" for todo in todos)
    result = Text()
    if todos:
        result.append(f"Checklist   {done}/{len(todos)} complete\n", "bold")
        for todo in todos:
            mark, style = {"completed": ("✓", "dim"), "in_progress": ("▶", "bold cyan"),
                           "cancelled": ("×", "dim")}.get(todo.get("status"), ("○", "default"))
            result.append(f"{mark} {clean(todo.get('content') or todo.get('title') or '')}\n", style)
    else:
        result.append(clean(payload.get("message") or "No checklist reported.") + "\n", "dim")
    runtime = arm.get("runtime") or {}
    result.append("\nRuntime\n", "bold")
    if runtime.get("reason"):
        result.append(clean(runtime["reason"]) + "\n")
    for label, value in (
        ("Profile", arm["id"]), ("Host", arm.get("host") or arm.get("agentId")),
        ("Harness", arm.get("harness")), ("Provider", arm.get("provider")), ("Model", arm.get("model")),
        ("Directory", arm.get("workdir")), ("Session", arm.get("sessionId")),
        ("Task", arm.get("currentTaskId")), ("Bug", arm.get("currentBugId")),
        ("Last output", age(arm["lastOutputAt"]) if arm.get("lastOutputAt") else None),
        ("Heartbeat", age(arm["lastHeartbeat"]) if arm.get("lastHeartbeat") else None),
        ("Activity", age(arm["lastActivityAt"]) if arm.get("lastActivityAt") else None),
    ):
        if value:
            result.append(f"{label:<13}", "dim")
            result.append(clean(value) + "\n")
    return result


def messages(payload):
    result = Text()
    for msg in payload.get("messages", []):
        info = msg.get("info") or msg
        role = info.get("role", "message")
        result.append(clean(role).capitalize() + "\n", "bold cyan" if role == "assistant" else "bold")
        for part in msg.get("parts") or [msg]:
            if part.get("type") == "tool":
                state = part.get("state") or {}
                tool = part.get("tool") or part.get("toolName") or part.get("name") or "tool"
                status = state.get("status") if isinstance(state, dict) else state
                result.append(f"  ↳ {clean(tool)} · {clean(status or 'called')}\n", "yellow")
            elif text := part.get("text") or part.get("content"):
                result.append(clean(text).strip() + "\n")
        if info.get("error"):
            result.append(clean(info["error"]) + "\n", "red")
        result.append("\n")
    return result or Text(clean(payload.get("message") or "No messages yet."), style="dim")


def activity(payload):
    result = Text()
    for event in payload.get("activity", []):
        result.append(clean(event.get("timestamp") or "") + "  ", "dim")
        result.append(clean(event.get("action") or "Event") + "\n", "bold")
        details = event.get("details") or {}
        if details:
            result.append(clean(details.get("message") or details.get("summary") or details)[:500] + "\n\n")
    return result or Text(clean(payload.get("message") or "No activity yet."), style="dim")


def usage(arm, payload):
    used, budget = arm.get("currentContextUsed") or 0, arm.get("contextBudget") or 0
    result = Text("Context\n", style="bold")
    if budget:
        filled = min(20, round(used / budget * 20))
        result.append("━" * filled, "cyan" if filled < 17 else "yellow")
        result.append("─" * (20 - filled), "dim")
        result.append(f"  {used / budget:.0%}\n{used:,} / {budget:,} tokens\n")
    else:
        result.append("Budget unavailable\n", "dim")
    for title, tokens, cost in (("Since launch", payload.get("tokens"), payload.get("cost")),
                                ("Lifetime", arm.get("totalTokens"), arm.get("totalCost"))):
        result.append(f"\n{title}\n", "bold")
        result.append(f"{tokens:,} tokens" if tokens is not None else "Tokens unavailable", "default")
        if title == "Since launch" and payload.get("estimate"):
            result.append(f" · ~${payload['estimate']['amount']:.4f} estimated")
        elif cost is not None:
            result.append(f" · ${cost:.4f}")
        result.append("\n")
    return result
