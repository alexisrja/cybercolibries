"use client";

import { useEffect, useRef, useState } from "react";
import { Send } from "lucide-react";
import type { CSSProperties } from "react";
import type { Alert, Feed } from "./data";
import { World } from "./world";
import flagCodes from "./flag-codes.json";
import styles from "./monitor.module.css";

const countries = new Intl.DisplayNames(["es"], { type: "region" });
const months = new Intl.DateTimeFormat("es-MX", { month: "long", year: "numeric", timeZone: "UTC" });
const mexicoMonth = new Intl.DateTimeFormat("sv-SE", {
  year: "numeric", month: "2-digit", timeZone: "America/Mexico_City",
});

const displayDate = new Intl.DateTimeFormat("es-MX", {
  day: "2-digit", month: "short", year: "numeric", timeZone: "America/Mexico_City",
});
const calendarDate = new Intl.DateTimeFormat("es-MX", {
  day: "2-digit", month: "short", year: "numeric", timeZone: "UTC",
});

function periodOf(date: string) {
  return date.length === 10 ? date.slice(0, 7) : mexicoMonth.format(new Date(date));
}

const mexicoDay = new Intl.DateTimeFormat("sv-SE", { timeZone: "America/Mexico_City" });

function countryLabel(country: string | null) {
  return country ? countries.of(country) ?? country : "País sin identificar";
}

function Country({ code }: { code: string | null }) {
  const index = code ? flagCodes.indexOf(code) : -1;
  return (
    <>
      {index >= 0 && (
        <i
          className={styles.flag}
          aria-hidden="true"
          style={{ backgroundPosition: `${-(index % 16) * 16}px ${-Math.floor(index / 16) * 12}px` }}
        />
      )}
      {countryLabel(code)}
    </>
  );
}

function useAutoScroll(period: string) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const rail = ref.current;
    if (!rail) return;
    rail.scrollTop = 0;
    const motion = matchMedia("(prefers-reduced-motion: reduce)");
    const timer = setInterval(() => {
      const limit = rail.scrollHeight - rail.clientHeight;
      if (!limit || motion.matches || document.hidden || rail.matches(":hover, :focus-within")) return;
      rail.scrollTop = rail.scrollTop >= limit ? 0 : rail.scrollTop + 1;
    }, 32);
    return () => clearInterval(timer);
  }, [period]);
  return ref;
}

export function Monitor() {
  const [feed, setFeed] = useState<Feed | null>(null);
  const [failed, setFailed] = useState(false);
  const [chosenMonth, setChosenMonth] = useState("");
  const [today, setToday] = useState("");

  useEffect(() => {
    const controller = new AbortController();
    let timeout: ReturnType<typeof setTimeout>;
    async function refresh() {
      setToday(mexicoDay.format());
      try {
        const response = await fetch("/monitor-ransomware/alerts", {
          cache: process.env.NODE_ENV === "production" ? "default" : "no-store",
          signal: controller.signal,
        });
        if (!response.ok) throw new Error("Historial no disponible");
        const next: Feed = await response.json();
        if (controller.signal.aborted) return;
        setFeed((current) => JSON.stringify(current) === JSON.stringify(next) ? current : next);
        setFailed(false);
        if (next.mode === "demo") {
          timeout = setTimeout(refresh, 60_000);
          return;
        }
      } catch {
        if (controller.signal.aborted) return;
        setFailed(true);
      }
      timeout = setTimeout(refresh, process.env.NODE_ENV === "production" ? 60_000 : 10_000);
    }
    void refresh();
    return () => {
      controller.abort();
      clearTimeout(timeout);
    };
  }, []);

  const availableMonths = [...new Set(feed?.alerts.map(({ date }) => periodOf(date)))].sort().reverse();
  const activeMonth = availableMonths.includes(chosenMonth) ? chosenMonth : availableMonths[0] ?? "";
  const leftRail = useAutoScroll(activeMonth);
  const rightRail = useAutoScroll(activeMonth);
  const todaysAlerts = (feed?.alerts ?? []).filter(({ date }) =>
    (date.length === 10 ? date : mexicoDay.format(new Date(date))) === today,
  );

  const latest = new Map<string, Alert>();
  for (const alert of feed?.alerts ?? []) {
    if (periodOf(alert.date) === activeMonth && !latest.has(alert.group)) latest.set(alert.group, alert);
  }
  const displayedGroups = [...latest.values()];
  const middle = Math.ceil(displayedGroups.length / 2);
  const left = displayedGroups.slice(0, middle);
  const right = displayedGroups.slice(middle);

  function cards(alerts: Alert[]) {
    return alerts.map((alert) => {
      const details = (
        <>
          <strong>{alert.group}</strong>
          <span>
            – {alert.victim} (<Country code={alert.country} />)
            {" – "}<time dateTime={alert.date}>
              {(alert.date.length === 10 ? calendarDate : displayDate).format(new Date(alert.date))}
            </time>
          </span>
        </>
      );
      return alert.telegramUrl ? (
        <a key={alert.group} className={styles.card} href={alert.telegramUrl}
          target="_blank" rel="noopener noreferrer" aria-label={`Ver alerta de ${alert.victim} en Telegram`}>
          <Send className={styles.telegramIcon} size={15} aria-hidden="true" />
          {details}
        </a>
      ) : <div key={alert.group} className={styles.card}>{details}</div>;
    });
  }

  return (
    <section data-ransomware-monitor className={styles.monitor} aria-label="Mapa de actividad de ransomware">
      <div className={styles.shell}>
        <div className={styles.today} aria-label="Presuntas víctimas de hoy">
          <span className={styles.todayLabel}>Presuntas víctimas de hoy</span>
          {todaysAlerts.length > 0 ? (
            <div className={styles.ticker} tabIndex={0} aria-label="Alertas de hoy">
              <div className={styles.tickerTrack} style={{ "--ticker-duration": `${Math.max(28, todaysAlerts.length * 6)}s` } as CSSProperties}>
                {[false, true].map((duplicate) => (
                  <ul key={String(duplicate)} className={styles.tickerList} aria-hidden={duplicate || undefined}>
                    {todaysAlerts.map((alert) => (
                      <li key={alert.id}>
                        {alert.telegramUrl ? (
                          <a href={alert.telegramUrl} target="_blank" rel="noopener noreferrer"
                            tabIndex={duplicate ? -1 : undefined}
                            aria-label={`Ver alerta de ${alert.victim} en Telegram`}>
                            <Send className={styles.telegramIcon} size={15} aria-hidden="true" />
                            <strong>{alert.victim}</strong>
                            <span>{alert.group} · <Country code={alert.country} /></span>
                          </a>
                        ) : (
                          <>
                            <strong>{alert.victim}</strong>
                            <span>{alert.group} · <Country code={alert.country} /></span>
                          </>
                        )}
                      </li>
                    ))}
                  </ul>
                ))}
              </div>
            </div>
          ) : <span className={styles.todayEmpty}>{feed ? "Sin registros para hoy" : "Cargando alertas…"}</span>}
        </div>
        <div className={styles.stage}>
          <div ref={leftRail} className={styles.cards} tabIndex={left.length ? 0 : undefined} aria-label="Grupos activos, columna izquierda">{cards(left)}</div>
          <World key={activeMonth} left={left} right={right} toolbar={
              <div className={styles.toolbar}>
                {failed && <span role="status">Historial no disponible</span>}
                <select aria-label="Periodo por mes" value={activeMonth} disabled={!availableMonths.length}
                  onChange={(event) => setChosenMonth(event.target.value)}>
                  {!availableMonths.length && <option value="">{feed ? "Sin datos" : "Cargando…"}</option>}
                  {availableMonths.map((month) => (
                    <option key={month} value={month}>{months.format(new Date(`${month}-01T00:00:00Z`))}</option>
                  ))}
                </select>
              </div>
          } />
          <div ref={rightRail} className={styles.cards} tabIndex={right.length ? 0 : undefined} aria-label="Grupos activos, columna derecha">{cards(right)}</div>
        </div>
        <footer className={styles.notice} aria-label="Aviso del monitor">
          <p>
            Este monitor tiene fines educativos y recopila información de fuentes públicas.
            Las menciones son afirmaciones de terceros y deben tratarse como reportes de presuntas víctimas.
            CyberColibríes no verifica estas afirmaciones ni se hace responsable de su contenido o del uso de esta información.
          </p>
          <p>
            Gracias a <a href="https://www.ransomlook.io/">RansomLook</a> y{" "}
            <a href="https://ransomware.live/">Ransomware.live</a> por su aporte a la comunidad.
          </p>
        </footer>
      </div>
    </section>
  );
}
