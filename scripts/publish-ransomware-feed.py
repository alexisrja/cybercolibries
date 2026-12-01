"""Publish a read-only projection of completed collector alerts."""

import argparse
from datetime import date, datetime
import hashlib
import json
import os
from pathlib import Path
import re
import sys
import tempfile
import unicodedata
from zoneinfo import ZoneInfo

MAX_FEED_BYTES = 2 * 1024 * 1024
MEXICO_CITY = ZoneInfo("America/Mexico_City")


def display_text(value, maximum):
    if not isinstance(value, str):
        return ""
    clean = "".join(
        " " if char.isspace() else char
        for char in value
        if char.isspace() or not unicodedata.category(char).startswith("C")
    )
    return " ".join(clean.split())[:maximum].strip()


def alert_date(raw):
    if not isinstance(raw, str):
        return None
    try:
        if re.fullmatch(r"[0-9]{4}-[0-9]{2}-[0-9]{2}", raw):
            return date.fromisoformat(raw).isoformat()
        parsed = datetime.fromisoformat(raw.replace("Z", "+00:00"))
        return parsed.astimezone(MEXICO_CITY).date().isoformat() if parsed.tzinfo else None
    except ValueError:
        return None


def build_feed(state, excluded, public_channel=None):
    sent = state.get("sent") if isinstance(state, dict) else None
    if not isinstance(sent, dict):
        raise ValueError("Invalid history")
    alerts = []
    for fingerprint, entry in sent.items():
        if not isinstance(entry, dict):
            continue
        record_id = hashlib.sha256(fingerprint.encode()).hexdigest()[:32]
        if record_id in excluded:
            continue
        victim = display_text(entry.get("victim"), 180)
        group = display_text(entry.get("group"), 80)
        discovered = alert_date(entry.get("date")) or alert_date(entry.get("sent_at"))
        if not victim or not group or not discovered:
            continue
        country = entry.get("country")
        if not isinstance(country, str) or not re.fullmatch(r"[A-Z]{2}", country):
            country = None
        message_id = entry.get("telegram_message_id")
        telegram_url = (
            f"https://t.me/{public_channel}/{message_id}"
            if public_channel and type(message_id) is int and message_id > 0
            else None
        )
        alerts.append({
            "id": record_id, "victim": victim, "group": group,
            "country": country, "date": discovered, "telegramUrl": telegram_url,
        })
    # Sorting by date alone preserves the collector's sequence among same-day records.
    alerts.reverse()
    alerts.sort(key=lambda alert: alert["date"], reverse=True)
    today = datetime.now(MEXICO_CITY).date().isoformat()
    monthly_groups = set()
    visible = []
    for alert in alerts:
        slot = (alert["date"][:7], alert["group"], alert["country"])
        if alert["date"] == today or slot not in monthly_groups:
            visible.append(alert)
        monthly_groups.add(slot)
    return {"mode": "history", "alerts": visible}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--history", type=Path, required=True)
    parser.add_argument("--exclude", type=Path, help="One public alert ID per line")
    parser.add_argument("--output", type=Path, help="Atomically replace the public JSON file")
    parser.add_argument("--public-telegram-channel", help="Public username of the original destination channel")
    args = parser.parse_args()
    channel = args.public_telegram_channel
    if channel and not re.fullmatch(r"[A-Za-z][A-Za-z0-9_]{4,31}", channel):
        parser.error("--public-telegram-channel requires a public Telegram username")
    try:
        state = json.loads(args.history.read_text(encoding="utf-8"))
        excluded = set(args.exclude.read_text(encoding="utf-8").split()) if args.exclude else set()
        feed = build_feed(state, excluded, channel)
        body = json.dumps(feed, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
        if len(body) > MAX_FEED_BYTES:
            raise ValueError("Feed exceeds size limit")
        if not args.output:
            sys.stdout.buffer.write(body)
            return 0
        if args.output.exists() and args.output.read_bytes() == body:
            return 0
        temp_path = None
        try:
            with tempfile.NamedTemporaryFile(dir=args.output.parent, delete=False) as output:
                temp_path = Path(output.name)
                output.write(body)
                output.flush()
                os.fsync(output.fileno())
                os.fchmod(output.fileno(), 0o644)
            os.replace(temp_path, args.output)
        finally:
            if temp_path is not None:
                temp_path.unlink(missing_ok=True)
        print(f"Exported {len(feed['alerts'])} public alerts")
        return 0
    except Exception as exc:
        print(f"Public monitor export failed: {type(exc).__name__}", file=sys.stderr)
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
