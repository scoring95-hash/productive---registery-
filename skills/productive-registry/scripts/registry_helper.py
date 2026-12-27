#!/usr/bin/env python3
"""Stdlib OpenJarvis helper for Productive Registry (StudyOSState JSON schema)."""

import argparse
import datetime as dt
import json
import secrets
import sys
from pathlib import Path


def today_key() -> str:
    return dt.date.today().isoformat()


def load_state(path: Path) -> dict:
    data = json.loads(path.read_text(encoding="utf-8"))
    if not isinstance(data, dict) or not isinstance(data.get("settings"), dict):
        raise ValueError("Not a valid Productive Registry StudyOSState JSON export.")
    return data


def cmd_summary(args: argparse.Namespace) -> None:
    state = load_state(Path(args.file))
    settings = state.get("settings", {})
    ws = settings.get("workspace", {})
    date_key = args.date or today_key()
    log = (state.get("dailyLogs") or {}).get(date_key, {})
    blocks = log.get("blocks") or {}
    ws_blocks = ws.get("blocks") or {}

    print(f"=== {ws.get('appName', 'Productive Registry')} ({ws.get('profileTag', 'custom')}) ===")
    print(f"Date: {date_key} | MVD active: {bool(log.get('mvdActive'))} | Floor: {settings.get('mvdFloorHours', 2)}h")
    for slot in ("block1", "block2", "gym", "block3"):
        b = blocks.get(slot) or {}
        title = (ws_blocks.get(slot) or {}).get("title", slot)
        mark = "x" if b.get("completed") else " "
        print(f"  [{mark}] {title}: {b.get('minutesLogged', 0)}m")

    lectures = log.get("pwLectures") or []
    unchecked = sum(1 for l in lectures if not l.get("dppSolved") or not l.get("notesRevised"))
    print(f"{ws.get('sessionPlural', 'Sessions')}: {len(lectures)}/{settings.get('pwLectureCap', 2)} (unchecked: {unchecked})")

    pending = [c for c in state.get("chapters", []) if c.get("status") in ("Priority Pending", "Needs Practice")]
    open_errors = [e for e in state.get("errorLog", []) if e.get("status") == "Revisit"]
    upcoming = [t for t in state.get("tests", []) if t.get("status") == "Upcoming"]
    print(f"Active {ws.get('itemPlural', 'Items')}: {len(pending)} | Open {ws.get('errorLogTitle', 'Errors')}: {len(open_errors)} | Upcoming {ws.get('milestoneLabel', 'Tests')}: {len(upcoming)}")


def cmd_errors(args: argparse.Namespace) -> None:
    state = load_state(Path(args.file))
    ws = state.get("settings", {}).get("workspace", {})
    revisit = [e for e in state.get("errorLog", []) if e.get("status") == "Revisit"]
    print(f"=== Open {ws.get('errorLogTitle', 'Errors')} ({len(revisit)}) ===")
    for e in revisit:
        print(f"- [{e.get('subject', '')} / {e.get('chapter', '')}] {e.get('summary', '')} ({e.get('mistakeType', '')})")
        if e.get("takeaway"):
            print(f"  Takeaway: {e['takeaway']}")


def cmd_add_card(args: argparse.Namespace) -> None:
    state = load_state(Path(args.file))
    cards = state.setdefault("customGrillCards", [])
    card = {
        "id": f"grill-oj-{secrets.token_hex(4)}",
        "subject": args.subject,
        "chapter": args.chapter,
        "level": args.level,
        "question": args.question,
        "answer": args.answer,
    }
    if args.cue:
        card["formulaCue"] = args.cue
    cards.append(card)
    out = Path(args.out)
    out.write_text(json.dumps(state, indent=2), encoding="utf-8")
    print(f"Added Grill Me card -> {out}")


def main() -> int:
    parser = argparse.ArgumentParser(description="OpenJarvis helper for Productive Registry backups.")
    sub = parser.add_subparsers(dest="cmd", required=True)

    p_sum = sub.add_parser("summary", help="Print daily status summary")
    p_sum.add_argument("file")
    p_sum.add_argument("--date")
    p_sum.set_defaults(func=cmd_summary)

    p_err = sub.add_parser("errors", help="List open Revisit error log entries")
    p_err.add_argument("file")
    p_err.set_defaults(func=cmd_errors)

    p_card = sub.add_parser("add-card", help="Append a custom Grill Me flashcard to a JSON copy")
    p_card.add_argument("file")
    p_card.add_argument("--subject", required=True)
    p_card.add_argument("--chapter", required=True)
    p_card.add_argument("--level", default="Core")
    p_card.add_argument("--question", required=True)
    p_card.add_argument("--answer", required=True)
    p_card.add_argument("--cue", default="")
    p_card.add_argument("--out", required=True)
    p_card.set_defaults(func=cmd_add_card)

    args = parser.parse_args()
    try:
        args.func(args)
        return 0
    except Exception as exc:
        print(f"Error: {exc}", file=sys.stderr)
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
