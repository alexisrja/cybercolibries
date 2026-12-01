"use client";

import { useEffect, useRef, useState } from "react";
import type { Alert } from "./data";
import styles from "./monitor.module.css";

type Point = [number, number];
type Marker = { point: Point; alerts: Set<string> };
type Flight = { start: Point; end: Point; control: Point; launched: number; country: string; victim: string; impacted?: boolean };
type Feature = {
  properties: { ISO_A2: string; ISO_A2_EH: string; LABEL_X: number; LABEL_Y: number };
  geometry: { type: "Polygon"; coordinates: Point[][] } | { type: "MultiPolygon"; coordinates: Point[][][] };
};

const width = 1000;
const height = 500;
const flightDuration = 1100;
const trailHold = 1400;
const trailFade = 8400;
const labelDuration = 7200;
function project([lon, lat]: Point): Point {
  return [(lon + 180) / 360 * width, (82 - lat) / 145 * height];
}

export function World({ left, right, feedUnavailable, periodLabel }: {
  left: Alert[];
  right: Alert[];
  feedUnavailable: boolean;
  periodLabel: string;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const markers = useRef(new Map<string, Marker>());
  const [features, setFeatures] = useState<Feature[]>([]);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    fetch("/monitor-world.geojson", { signal: controller.signal })
      .then((response) => {
        if (!response.ok) throw new Error("Mapa no disponible");
        return response.json();
      })
      .then((map: { features: Feature[] }) => setFeatures(map.features))
      .catch(() => { if (!controller.signal.aborted) setFailed(true); });
    return () => controller.abort();
  }, []);

  useEffect(() => {
    const ctx = canvas.current?.getContext("2d");
    if (!ctx || !features.length) return;
    const base = document.createElement("canvas");
    base.width = width;
    base.height = height;
    const map = base.getContext("2d")!;
    const texture = document.createElement("canvas");
    texture.width = texture.height = 6;
    const textureContext = texture.getContext("2d")!;
    textureContext.fillStyle = "#33CBFC55";
    textureContext.fillRect(2, 2, 1, 1);
    const landDots = map.createPattern(texture, "repeat");
    const landColor = map.createLinearGradient(0, 0, 0, height);
    landColor.addColorStop(0, "#10386D");
    landColor.addColorStop(.48, "#092D60");
    landColor.addColorStop(1, "#061F45");
    const destinations = new Map<string, Point>();
    for (const { geometry, properties } of features) {
      if (properties.ISO_A2 === "AQ") continue;
      const polygons = geometry.type === "Polygon" ? [geometry.coordinates] : geometry.coordinates;
      map.beginPath();
      for (const polygon of polygons) {
        for (const ring of polygon) {
          ring.forEach((point, index) => {
            const [x, y] = project(point);
            if (index === 0) map.moveTo(x, y);
            else map.lineTo(x, y);
          });
          map.closePath();
        }
      }
      map.fillStyle = landColor;
      map.fill("evenodd");
      if (landDots) {
        map.fillStyle = landDots;
        map.fill("evenodd");
      }
      map.strokeStyle = "#327FBB";
      map.lineWidth = .65;
      map.stroke();
      const code = properties.ISO_A2 === "-99" ? properties.ISO_A2_EH : properties.ISO_A2;
      if (code && Number.isFinite(properties.LABEL_X) && Number.isFinite(properties.LABEL_Y)) {
        destinations.set(code, project([properties.LABEL_X, properties.LABEL_Y]));
      }
    }

    const mapCanvas = canvas.current;
    const world = mapCanvas?.parentElement;
    const rails = [world?.previousElementSibling, world?.nextElementSibling];
    const points = markers.current;
    function visibleConnections() {
      if (!mapCanvas) return [];
      const bounds = mapCanvas.getBoundingClientRect();
      if (!bounds.height) return [];
      const stacked = matchMedia("(max-width: 900px) and (orientation: portrait)").matches;
      return [left, right].flatMap((side, sideIndex) => {
        const rail = rails[sideIndex];
        if (!rail) return [];
        const railBounds = rail.getBoundingClientRect();
        let first = 0;
        let endIndex = rail.children.length;
        while (first < endIndex) {
          const middle = Math.floor((first + endIndex) / 2);
          if (rail.children[middle].getBoundingClientRect().top < railBounds.top - .5) first = middle + 1;
          else endIndex = middle;
        }

        const visibleIndices = [];
        for (let index = first; index < rail.children.length; index++) {
          if (rail.children[index].getBoundingClientRect().bottom > railBounds.bottom + .5) break;
          visibleIndices.push(index);
        }
        return visibleIndices.flatMap((index) => {
          const alert = side[index];
          if (!alert.country) return [];
          const end = destinations.get(alert.country);
          const element = rail.children[index];
          if (!end || !element) return [];
          const card = element.getBoundingClientRect();
          const center = card.top + card.height / 2;
          if (card.top < railBounds.top - .5 || card.bottom > railBounds.bottom + .5) return [];
          const start: Point = stacked
            ? [width * (sideIndex ? .75 : .25), height]
            : [sideIndex ? width : 0, Math.max(0, Math.min(height, (center - bounds.top) / bounds.height * height))];
          const control: Point = [(start[0] + end[0]) / 2, Math.min(start[1], end[1]) - 80];
          return [{ id: alert.id, element, country: alert.country, victim: alert.victim, start, end, control }];
        });
      });
    }
    let visible = new Set<string>();
    const flights = new Map<string, Flight>();
    let latestFlight: string | null = null;
    const latestImpact = new Map<string, string>();

    function position(start: Point, control: Point, end: Point, t: number): Point {
      const a = (1 - t) ** 2;
      const b = 2 * (1 - t) * t;
      return [a * start[0] + b * control[0] + t ** 2 * end[0],
        a * start[1] + b * control[1] + t ** 2 * end[1]];
    }

    let frame = 0;
    const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
    function recordImpact(id: string, country: string, point: Point) {
      const marker = points.get(country) ?? { point, alerts: new Set<string>() };
      marker.alerts.add(id);
      points.set(country, marker);
      return marker;
    }

    function drawMarker({ point: end, alerts }: Marker) {
      if (!ctx) return;
      ctx.globalAlpha = 1;
      ctx.shadowBlur = 22;
      ctx.shadowColor = "#E64B8E";
      const halo = ctx.createRadialGradient(...end, 0, ...end, 22);
      halo.addColorStop(0, "#E64B8EBB");
      halo.addColorStop(1, "#E64B8E00");
      ctx.fillStyle = halo;
      ctx.beginPath();
      ctx.arc(...end, 22, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = "#E64B8E";
      ctx.beginPath();
      ctx.arc(...end, 5, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = "#F0FCFF";
      ctx.beginPath();
      ctx.arc(...end, 2.3, 0, Math.PI * 2);
      ctx.fill();
      if (alerts.size > 1) {
        const count = String(alerts.size);
        ctx.shadowBlur = 0;
        ctx.font = "700 10px system-ui, sans-serif";
        ctx.textAlign = "center";
        const badgeWidth = Math.max(16, ctx.measureText(count).width + 8);
        const badgeX = Math.min(width - badgeWidth - 1, end[0] + 7);
        const badgeY = Math.max(1, end[1] - 17);
        ctx.beginPath();
        ctx.roundRect(badgeX, badgeY, badgeWidth, 15, 5);
        ctx.fillStyle = "#011432";
        ctx.fill();
        ctx.lineWidth = 1;
        ctx.strokeStyle = "#E64B8E";
        ctx.stroke();
        ctx.fillStyle = "#FFD8E9";
        ctx.fillText(count, badgeX + badgeWidth / 2, badgeY + 11);
      }
    }

    function render(time: number) {
      if (!ctx) return;
      ctx.clearRect(0, 0, width, height);
      ctx.drawImage(base, 0, 0);
      for (const point of points.values()) drawMarker(point);
      for (const [id, flight] of flights) {
        const { start, end, control, launched, country, victim } = flight;
        const elapsed = time - launched;
        const t = Math.max(0, Math.min(elapsed / flightDuration, 1));
        const impactTime = elapsed - flightDuration;
        const fadeProgress = Math.max(0, (impactTime - trailHold) / trailFade);
        if (fadeProgress >= 1) {
          flights.delete(id);
          continue;
        }
        const isLatest = id === latestFlight;
        ctx.strokeStyle = isLatest ? "#33CBFC" : "#2BADF1";
        ctx.shadowColor = "#33CBFC";
        ctx.shadowBlur = isLatest ? 22 : 12;
        ctx.globalAlpha = (isLatest ? .82 : .43) * (1 - fadeProgress);
        ctx.lineWidth = 3.5;
        ctx.lineCap = "round";
        ctx.beginPath();
        ctx.moveTo(...start);
        ctx.quadraticCurveTo(...control, ...end);
        ctx.stroke();

        if (t < 1) {
          const tail = Math.max(0, t - .3);
          const head = position(start, control, end, t);
          const back = position(start, control, end, tail);
          const glow = ctx.createLinearGradient(...back, ...head);
          glow.addColorStop(0, "#0E77D300");
          glow.addColorStop(.45, "#2BADF1");
          glow.addColorStop(1, "#C0EEFC");
          ctx.globalAlpha = isLatest ? 1 : .68;
          ctx.strokeStyle = glow;
          ctx.shadowBlur = 24;
          ctx.lineWidth = 6;
          ctx.lineCap = "round";
          ctx.beginPath();
          ctx.moveTo(...back);
          for (let i = 1; i <= 12; i++) ctx.lineTo(...position(start, control, end, tail + (t - tail) * i / 12));
          ctx.stroke();
          ctx.fillStyle = "#F0FCFF";
          ctx.beginPath();
          ctx.arc(...head, 4.5, 0, Math.PI * 2);
          ctx.fill();
        }

        if (t === 1) {
          if (!flight.impacted) {
            flight.impacted = true;
            latestImpact.set(country, id);
            drawMarker(recordImpact(id, country, end));
          }
          if (impactTime >= labelDuration) continue;
          if (latestImpact.get(country) === id) {
            const labelProgress = impactTime / labelDuration;
            const label = victim.length > 48 ? `${victim.slice(0, 45)}…` : victim;
            ctx.font = "600 15px system-ui, sans-serif";
            ctx.textAlign = "center";
            const labelWidth = Math.min(244, ctx.measureText(label).width + 22);
            const labelX = Math.max(labelWidth / 2 + 3, Math.min(width - labelWidth / 2 - 3, end[0]));
            const labelY = Math.max(4, end[1] - 39 - 30 * labelProgress);
            ctx.globalAlpha = Math.min(1, (1 - labelProgress) * 1.55);
            ctx.shadowBlur = 0;
            ctx.lineWidth = 1;
            ctx.strokeStyle = "#2BADF1";
            ctx.beginPath();
            ctx.moveTo(end[0], end[1] - 6);
            ctx.lineTo(labelX, labelY + 24);
            ctx.stroke();
            ctx.beginPath();
            ctx.roundRect(labelX - labelWidth / 2, labelY, labelWidth, 24, 5);
            ctx.fillStyle = "#011432ED";
            ctx.fill();
            ctx.strokeStyle = "#2BADF188";
            ctx.stroke();
            ctx.fillStyle = "#C0EEFC";
            ctx.fillText(label, labelX, labelY + 17, labelWidth - 16);
          }

          const burst = impactTime / 900;
          if (burst < 1) {
            ctx.globalAlpha = 1 - burst;
            ctx.strokeStyle = "#E64B8E";
            ctx.lineWidth = 2;
            ctx.beginPath();
            ctx.arc(...end, 5 + 28 * burst, 0, Math.PI * 2);
            ctx.stroke();
            ctx.fillStyle = "#C0EEFC";
            for (let spark = 0; spark < 8; spark++) {
              const angle = spark * Math.PI / 4;
              const radius = 7 + burst * (25 + (spark % 3) * 6);
              ctx.beginPath();
              ctx.arc(end[0] + Math.cos(angle) * radius, end[1] + Math.sin(angle) * radius, 1.75, 0, Math.PI * 2);
              ctx.fill();
            }
          }
        }
      }
      ctx.globalAlpha = 1;
      ctx.shadowBlur = 0;
      if (flights.size) frame = requestAnimationFrame(render);
    }

    function syncConnections(forcePaint = false) {
      const connections = visibleConnections();
      const launched = performance.now();
      let needsPaint = forcePaint;
      for (const { id, element, ...connection } of connections) {
        if (visible.has(id) || flights.has(id)) continue;
        needsPaint = true;
        if (reduced) {
          recordImpact(id, connection.country, connection.end);
          continue;
        }
        latestFlight = id;
        flights.set(id, { ...connection, launched });
        element.animate([
          { borderColor: "#C0EEFC", boxShadow: "inset 0 0 1.1rem #33CBFC70, 0 0 .85rem #33CBFC75" },
          { borderColor: "", boxShadow: "" },
        ], { duration: 900, easing: "ease-out" });
      }
      visible = new Set(connections.map(({ id }) => id));
      if (!needsPaint) return;
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(render);
    }
    syncConnections(true);
    const observer = new ResizeObserver(() => syncConnections(true));
    if (mapCanvas) observer.observe(mapCanvas);
    const onRailScroll = () => syncConnections();
    for (const rail of rails) rail?.addEventListener("scroll", onRailScroll);
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
      for (const rail of rails) rail?.removeEventListener("scroll", onRailScroll);
    };
  }, [features, left, right]);

  return (
    <div className={styles.world}>
      <canvas ref={canvas} width={width} height={height} role="img" aria-label="Mapa mundial con conexiones de cada grupo al país de su última alerta" />
      {periodLabel && <span className={styles.period}>Periodo mostrado · {periodLabel}</span>}
      {(failed || feedUnavailable) && (
        <p role="status">{failed ? "No se pudo cargar el mapa." : "Historial no disponible"}</p>
      )}
    </div>
  );
}
