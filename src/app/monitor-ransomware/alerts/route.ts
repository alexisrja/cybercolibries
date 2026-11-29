import { readFile } from "node:fs/promises";
import { demoFeed, type Alert, type Feed } from "../data";

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export async function GET() {
  if (process.env.NODE_ENV === "production") {
    return Response.json({ error: "El feed público no está disponible." }, {
      status: 503,
      headers: { "Cache-Control": "no-store" },
    });
  }

  const history = process.env.RANSOMWARE_MONITOR_HISTORY;
  const channel = process.env.RANSOMWARE_MONITOR_CHANNEL?.trim().replace(/^@/, "");
  const channelPath = channel && /^-100[1-9][0-9]+$/.test(channel)
    ? `c/${channel.slice(4)}`
    : channel && /^[a-zA-Z0-9_]{5,32}$/.test(channel) ? channel : null;
  if (!history) return Response.json(demoFeed);

  try {
    const state: unknown = JSON.parse(await readFile(history, "utf8"));
    if (!isRecord(state) || !isRecord(state.sent)) throw new Error("Invalid history");
    const alerts: Alert[] = [];
    for (const [id, entry] of Object.entries(state.sent)) {
      if (!isRecord(entry) || typeof entry.victim !== "string" || typeof entry.group !== "string") continue;
      const date = typeof entry.date === "string" ? entry.date : entry.sent_at;
      if (typeof date !== "string" || !Number.isFinite(Date.parse(date))) continue;
      const country = typeof entry.country === "string" && /^[A-Z]{2}$/i.test(entry.country)
        ? entry.country.toUpperCase()
        : null;
      const message = entry.telegram_message_id;
      alerts.push({
        id,
        victim: entry.victim,
        group: entry.group,
        country,
        date,
        telegramUrl: channelPath && typeof message === "number" && Number.isSafeInteger(message) && message > 0
          ? `https://t.me/${channelPath}/${message}`
          : null,
      });
    }
    alerts.sort((a, b) => Date.parse(b.date) - Date.parse(a.date));
    return Response.json({ mode: "history", alerts } satisfies Feed, {
      headers: { "Cache-Control": "no-store" },
    });
  } catch {
    return Response.json({ error: "No se pudo leer el historial local." }, { status: 503 });
  }
}
