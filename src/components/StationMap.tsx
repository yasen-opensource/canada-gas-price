"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import * as maplibregl from "maplibre-gl";
import type {
  GeoJSONSource,
  GeoJSONSourceSpecification,
  Map as LibreMap,
  Marker as LibreMarker,
  Popup as LibrePopup,
  StyleSpecification,
} from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import { QueryClientProvider, useQueryClient } from "@tanstack/react-query";
import { createRoot, type Root } from "react-dom/client";
import { flushSync } from "react-dom";
import StationPopup from "@/components/StationPopup";
import {
  loadSanitizedStyle,
  resolveMapStyle,
  stripMapStyleNoise,
  stripPoliticalLayers,
} from "@/lib/maplibre-style";
import type { Station } from "@/lib/types";

export type MapViewport = {
  center: [number, number]; // [lng, lat]
  zoom: number;
  radiusKm: number;
};

export type StationMapStation = Station & {
  source?: string;
  isHub?: boolean;
};

export type StationMapProps = {
  stations: StationMapStation[];
  center?: [number, number]; // [lng, lat]
  zoom?: number;
  selectedStationId?: string | null;
  onSelectStation?: (station: StationMapStation) => void;
  onViewportChange?: (viewport: MapViewport) => void;
  userLocation?: [number, number] | null; // [lng, lat]
  locateRequestKey?: number;
  className?: string;
};

const DEFAULT_CENTER: [number, number] = [-73.5673, 45.5017]; // Montreal [lng, lat]
const NATIONAL_ZOOM_THRESHOLD = 4.8;
const WORKER_PROXY_URL = "/api/map-worker";

type BrandTheme = {
  key: string;
  label: string;
  bg: string;
  fg: string;
  ring: string;
  fontSize?: number;
};

const BRAND_THEMES: Record<string, BrandTheme> = {
  "petro-canada": { key: "petro-canada", label: "PC", bg: "#d71920", fg: "#ffffff", ring: "#ffffff", fontSize: 22 },
  "petro-plus": { key: "petro-plus", label: "P+", bg: "#0f766e", fg: "#ffffff", ring: "#fef08a", fontSize: 20 },
  "petro-t": { key: "petro-t", label: "PT", bg: "#7c3aed", fg: "#ffffff", ring: "#ffffff", fontSize: 21 },
  "super-gaz": { key: "super-gaz", label: "SG", bg: "#ea580c", fg: "#ffffff", ring: "#ffffff", fontSize: 21 },
  esso: { key: "esso", label: "Esso", bg: "#ffffff", fg: "#e11d48", ring: "#1d4ed8", fontSize: 18 },
  shell: { key: "shell", label: "Shell", bg: "#fbbf24", fg: "#dc2626", ring: "#dc2626", fontSize: 16 },
  ultramar: { key: "ultramar", label: "U", bg: "#1e3a8a", fg: "#ffffff", ring: "#f97316", fontSize: 24 },
  irving: { key: "irving", label: "IRV", bg: "#1d4ed8", fg: "#ffffff", ring: "#dc2626", fontSize: 17 },
  costco: { key: "costco", label: "COSTCO", bg: "#e11d48", fg: "#ffffff", ring: "#1d4ed8", fontSize: 11 },
  "canadian-tire": { key: "canadian-tire", label: "CT", bg: "#dc2626", fg: "#ffffff", ring: "#16a34a", fontSize: 22 },
  mobil: { key: "mobil", label: "Mobil", bg: "#ffffff", fg: "#1d4ed8", ring: "#dc2626", fontSize: 16 },
  chevron: { key: "chevron", label: "CHV", bg: "#1d4ed8", fg: "#ffffff", ring: "#dc2626", fontSize: 17 },
  husky: { key: "husky", label: "HSK", bg: "#b91c1c", fg: "#ffffff", ring: "#ffffff", fontSize: 17 },
  pioneer: { key: "pioneer", label: "PNR", bg: "#eab308", fg: "#111827", ring: "#ffffff", fontSize: 17 },
  couche: { key: "couche", label: "CT", bg: "#dc2626", fg: "#fef08a", ring: "#ffffff", fontSize: 21 },
  default: { key: "default", label: "⛽", bg: "#059669", fg: "#ffffff", ring: "#ffffff", fontSize: 22 },
};

const BRAND_KEYS = Object.keys(BRAND_THEMES);

const FALLBACK_PALETTE = [
  { bg: "#0284c7", fg: "#ffffff", ring: "#ffffff" },
  { bg: "#4f46e5", fg: "#ffffff", ring: "#ffffff" },
  { bg: "#0d9488", fg: "#ffffff", ring: "#ffffff" },
  { bg: "#b45309", fg: "#ffffff", ring: "#fef08a" },
  { bg: "#be123c", fg: "#ffffff", ring: "#ffffff" },
  { bg: "#334155", fg: "#ffffff", ring: "#ffffff" },
];

function isHubStation(station: StationMapStation): boolean {
  return (
    Boolean(station.isHub) ||
    String(station.id).startsWith("hub-") ||
    station.source === "canada-city-hubs"
  );
}

function hashString(input: string): number {
  let hash = 0;
  for (let i = 0; i < input.length; i++) {
    hash = (hash * 31 + input.charCodeAt(i)) >>> 0;
  }
  return hash;
}

function resolveBrandKey(brand?: string, name?: string): string {
  const raw = `${brand || ""} ${name || ""}`.toLowerCase();
  if (raw.includes("petro-canada") || raw.includes("petro canada")) return "petro-canada";
  if (raw.includes("petro-plus") || raw.includes("petro plus")) return "petro-plus";
  if (raw.includes("petro-t") || raw.includes("petro t")) return "petro-t";
  if (raw.includes("super gaz") || raw.includes("supergaz")) return "super-gaz";
  if (raw.includes("esso")) return "esso";
  if (raw.includes("shell")) return "shell";
  if (raw.includes("ultramar")) return "ultramar";
  if (raw.includes("irving")) return "irving";
  if (raw.includes("costco")) return "costco";
  if (raw.includes("canadian tire") || raw.includes("gas+")) return "canadian-tire";
  if (raw.includes("mobil")) return "mobil";
  if (raw.includes("chevron")) return "chevron";
  if (raw.includes("husky")) return "husky";
  if (raw.includes("pioneer")) return "pioneer";
  if (raw.includes("couche-tard") || raw.includes("couche tard") || raw.includes("circle k")) {
    return "couche";
  }
  return "default";
}

function buildDynamicTheme(labelSource: string): BrandTheme {
  const cleaned = (labelSource || "Fuel").trim();
  const hash = hashString(cleaned.toLowerCase());
  const palette = FALLBACK_PALETTE[hash % FALLBACK_PALETTE.length];
  const tokens = cleaned.split(/[\s\-/]+/).filter(Boolean);
  const shortLabel =
    tokens.length >= 2
      ? `${tokens[0][0] ?? ""}${tokens[1][0] ?? ""}`.toUpperCase()
      : cleaned.slice(0, 2).toUpperCase();

  return {
    key: `dyn-${encodeURIComponent(cleaned.toLowerCase())}`,
    label: shortLabel || "⛽",
    bg: palette.bg,
    fg: palette.fg,
    ring: palette.ring,
    fontSize: 20,
  };
}

function getStationIconId(station: StationMapStation): string {
  const brandKey = resolveBrandKey(station.brand, station.name);
  if (brandKey !== "default") return `brand-badge-${brandKey}`;
  const label = (station.brand || station.name || "").trim();
  if (!label || label.toLowerCase() === "station") return "brand-badge-default";
  return `brand-dyn-${encodeURIComponent(label)}`;
}

function createEmptyImageData(): ImageData {
  return new ImageData(new Uint8ClampedArray([0, 0, 0, 0]), 1, 1);
}

function createCircularBrandImage(theme: BrandTheme): ImageData {
  const size = 64;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d");
  if (!ctx) return new ImageData(size, size);

  const cx = size / 2;
  const cy = size / 2;
  const radius = 27;

  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy + 1, radius, 0, Math.PI * 2);
  ctx.fillStyle = "rgba(15, 23, 42, 0.28)";
  ctx.fill();
  ctx.restore();

  ctx.beginPath();
  ctx.arc(cx, cy, radius, 0, Math.PI * 2);
  ctx.fillStyle = theme.bg;
  ctx.fill();

  ctx.lineWidth = 4;
  ctx.strokeStyle = theme.ring;
  ctx.stroke();

  if (theme.ring !== "#ffffff") {
    ctx.beginPath();
    ctx.arc(cx, cy, radius + 1.5, 0, Math.PI * 2);
    ctx.lineWidth = 1.5;
    ctx.strokeStyle = "#ffffff";
    ctx.stroke();
  }

  ctx.fillStyle = theme.fg;
  ctx.font = `800 ${theme.fontSize ?? 18}px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(theme.label, cx, cy + 1);

  return ctx.getImageData(0, 0, size, size);
}

function ensureBrandIcon(map: LibreMap, brandKey: string): string {
  const resolvedKey = BRAND_THEMES[brandKey] ? brandKey : "default";
  const iconId = `brand-badge-${resolvedKey}`;
  if (!map.hasImage(iconId)) {
    map.addImage(iconId, createCircularBrandImage(BRAND_THEMES[resolvedKey]), {
      pixelRatio: 2,
    });
  }
  return iconId;
}

function ensureDynamicBrandIcon(map: LibreMap, iconId: string): void {
  if (map.hasImage(iconId)) return;
  const encoded = iconId.replace("brand-dyn-", "");
  let decoded = "Fuel";
  try {
    decoded = decodeURIComponent(encoded);
  } catch {
    decoded = encoded;
  }
  map.addImage(iconId, createCircularBrandImage(buildDynamicTheme(decoded)), {
    pixelRatio: 2,
  });
}

function registerAllBrandIcons(map: LibreMap, stations: StationMapStation[]) {
  for (const key of BRAND_KEYS) {
    ensureBrandIcon(map, key);
  }
  for (const s of stations) {
    const iconId = getStationIconId(s);
    if (iconId.startsWith("brand-dyn-")) {
      ensureDynamicBrandIcon(map, iconId);
    }
  }
}

function buildClusterPropertiesSpec(): Record<string, unknown> {
  const props: Record<string, unknown> = {
    hub_count: ["+", ["case", ["==", ["get", "isHub"], true], 1, 0]],
  };
  for (const key of BRAND_KEYS) {
    props[`cnt_${key}`] = [
      "+",
      ["case", ["==", ["get", "brandKey"], key], 1, 0],
    ];
  }
  return props;
}

function polarToCartesian(cx: number, cy: number, r: number, angleRad: number) {
  return {
    x: cx + r * Math.cos(angleRad),
    y: cy + r * Math.sin(angleRad),
  };
}

function createClusterPieElement(
  counts: Array<{ key: string; count: number }>,
  total: number,
  isHubCluster: boolean
): HTMLDivElement {
  const size = isHubCluster ? 52 : total >= 20 ? 66 : total >= 6 ? 60 : 54;
  const cx = size / 2;
  const cy = size / 2;
  const r = size / 2 - 3;

  const wrapper = document.createElement("div");
  wrapper.style.position = "relative";
  wrapper.style.width = `${size}px`;
  wrapper.style.height = `${size}px`;
  wrapper.style.cursor = "pointer";
  wrapper.style.userSelect = "none";
  wrapper.style.borderRadius = "9999px";
  wrapper.style.boxShadow = "0 2px 6px rgba(15, 23, 42, 0.3)";

  const ns = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(ns, "svg");
  svg.setAttribute("xmlns", ns);
  svg.setAttribute("width", String(size));
  svg.setAttribute("height", String(size));
  svg.setAttribute("viewBox", `0 0 ${size} ${size}`);
  svg.style.display = "block";
  svg.style.width = "100%";
  svg.style.height = "100%";
  svg.style.pointerEvents = "none";

  if (isHubCluster) {
    const ring = document.createElementNS(ns, "circle");
    ring.setAttribute("cx", String(cx));
    ring.setAttribute("cy", String(cy));
    ring.setAttribute("r", String(r));
    ring.setAttribute("fill", "#0f172a");
    ring.setAttribute("stroke", "#f59e0b");
    ring.setAttribute("stroke-width", "3");
    svg.appendChild(ring);
    wrapper.appendChild(svg);

    const badge = document.createElement("span");
    badge.textContent = "REF";
    Object.assign(badge.style, {
      position: "absolute",
      left: "50%",
      top: "50%",
      transform: "translate(-50%, -50%)",
      color: "#fef3c7",
      fontSize: "11px",
      fontWeight: "800",
      lineHeight: "1",
      letterSpacing: "0.02em",
      pointerEvents: "none",
    });
    wrapper.appendChild(badge);
    return wrapper;
  }

  const sorted = [...counts].sort((a, b) => b.count - a.count);
  const sum = Math.max(1, sorted.reduce((acc, item) => acc + item.count, 0));

  let startAngle = -Math.PI / 2;
  for (const item of sorted) {
    if (item.count <= 0) continue;
    const theme = BRAND_THEMES[item.key] || BRAND_THEMES.default;
    const slice = (item.count / sum) * Math.PI * 2;
    const endAngle = startAngle + slice;

    if (sorted.length === 1) {
      const circle = document.createElementNS(ns, "circle");
      circle.setAttribute("cx", String(cx));
      circle.setAttribute("cy", String(cy));
      circle.setAttribute("r", String(r));
      circle.setAttribute("fill", theme.bg);
      circle.setAttribute("stroke", "#ffffff");
      circle.setAttribute("stroke-width", "2.5");
      svg.appendChild(circle);
    } else {
      const p1 = polarToCartesian(cx, cy, r, startAngle);
      const p2 = polarToCartesian(cx, cy, r, endAngle);
      const largeArc = slice > Math.PI ? 1 : 0;
      const d = [
        `M ${cx} ${cy}`,
        `L ${p1.x} ${p1.y}`,
        `A ${r} ${r} 0 ${largeArc} 1 ${p2.x} ${p2.y}`,
        "Z",
      ].join(" ");

      const path = document.createElementNS(ns, "path");
      path.setAttribute("d", d);
      path.setAttribute("fill", theme.bg);
      path.setAttribute("stroke", "#ffffff");
      path.setAttribute("stroke-width", "1.6");
      svg.appendChild(path);
    }

    if (slice >= 0.55 || sorted.length <= 3) {
      const mid = startAngle + slice / 2;
      const badgePos = polarToCartesian(cx, cy, r * 0.7, mid);
      const badgeR = slice < 0.75 ? 8 : 9.5;

      const badge = document.createElementNS(ns, "circle");
      badge.setAttribute("cx", String(badgePos.x));
      badge.setAttribute("cy", String(badgePos.y));
      badge.setAttribute("r", String(badgeR));
      badge.setAttribute("fill", theme.bg);
      badge.setAttribute("stroke", theme.ring);
      badge.setAttribute("stroke-width", "1.4");
      svg.appendChild(badge);

      const label = document.createElementNS(ns, "text");
      label.setAttribute("x", String(badgePos.x));
      label.setAttribute("y", String(badgePos.y + 0.5));
      label.setAttribute("text-anchor", "middle");
      label.setAttribute("dominant-baseline", "central");
      label.setAttribute("fill", theme.fg);
      label.setAttribute("font-size", theme.label.length > 3 ? "5.5" : "7");
      label.setAttribute("font-weight", "800");
      label.textContent = theme.label;
      svg.appendChild(label);
    }

    startAngle = endAngle;
  }

  wrapper.appendChild(svg);

  // Render center count with DOM so mobile WebViews never drop the number.
  const centerSize = Math.round(size * 0.48);
  const centerBadge = document.createElement("span");
  centerBadge.textContent =
    total >= 1000 ? `${Math.round(total / 1000)}k` : String(total);
  Object.assign(centerBadge.style, {
    position: "absolute",
    left: "50%",
    top: "50%",
    transform: "translate(-50%, -50%)",
    width: `${centerSize}px`,
    height: `${centerSize}px`,
    borderRadius: "9999px",
    backgroundColor: "#0f172a",
    color: "#ffffff",
    border: "2px solid #ffffff",
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    fontSize: total >= 100 ? "10px" : "12px",
    fontWeight: "800",
    lineHeight: "1",
    fontFamily:
      '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif',
    pointerEvents: "none",
    zIndex: "2",
  });
  wrapper.appendChild(centerBadge);

  return wrapper;
}

class PopupErrorBoundary extends React.Component<
  { children: React.ReactNode; resetKey?: string },
  { error: Error | null }
> {
  state = { error: null as Error | null };

  static getDerivedStateFromError(error: Error) {
    return { error };
  }

  componentDidUpdate(prevProps: { resetKey?: string }) {
    if (prevProps.resetKey !== this.props.resetKey && this.state.error) {
      this.setState({ error: null });
    }
  }

  componentDidCatch(error: Error) {
    console.error("StationPopup render error:", error);
  }

  render() {
    if (this.state.error) {
      return (
        <div className="text-xs text-red-600">
          {this.state.error.message || "Failed to render station popup."}
        </div>
      );
    }
    return this.props.children;
  }
}

function isValidCoords(
  coords: [number, number] | null | undefined
): coords is [number, number] {
  return (
    Array.isArray(coords) &&
    coords.length === 2 &&
    Number.isFinite(coords[0]) &&
    Number.isFinite(coords[1])
  );
}

function haversineKm(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const toRad = (d: number) => (d * Math.PI) / 180;
  const R = 6371;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) *
      Math.cos(toRad(lat2)) *
      Math.sin(dLng / 2) *
      Math.sin(dLng / 2);
  return 2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function toGeoJson(
  stations: StationMapStation[]
): GeoJSON.FeatureCollection<GeoJSON.Point, Record<string, unknown>> {
  return {
    type: "FeatureCollection",
    features: stations
      .filter((s) => Number.isFinite(s.lat) && Number.isFinite(s.lng))
      .map((s) => {
        const brandKey = resolveBrandKey(s.brand, s.name);
        const hub = isHubStation(s);
        return {
          type: "Feature",
          geometry: {
            type: "Point",
            coordinates: [s.lng, s.lat],
          },
          properties: {
            id: String(s.id),
            brand: s.brand,
            name: s.name,
            address: s.address,
            lat: s.lat,
            lng: s.lng,
            brandKey,
            isHub: hub,
            iconId: getStationIconId(s),
          },
        };
      }),
  };
}

function syncUserLocationLayer(map: LibreMap, coords: [number, number] | null) {
  const valid = isValidCoords(coords);

  const data: GeoJSON.FeatureCollection<GeoJSON.Point> = {
    type: "FeatureCollection",
    features: valid
      ? [
          {
            type: "Feature",
            geometry: { type: "Point", coordinates: coords },
            properties: {},
          },
        ]
      : [],
  };

  const existing = map.getSource("user-location") as GeoJSONSource | undefined;
  if (existing) {
    existing.setData(data);
  } else {
    map.addSource("user-location", { type: "geojson", data });
  }

  if (!map.getLayer("user-location-halo")) {
    map.addLayer({
      id: "user-location-halo",
      type: "circle",
      source: "user-location",
      paint: {
        "circle-radius": 18,
        "circle-color": "#2563eb",
        "circle-opacity": 0.22,
      },
    });
  } else {
    map.moveLayer("user-location-halo");
  }

  if (!map.getLayer("user-location-dot")) {
    map.addLayer({
      id: "user-location-dot",
      type: "circle",
      source: "user-location",
      paint: {
        "circle-radius": 8,
        "circle-color": "#2563eb",
        "circle-stroke-width": 2.5,
        "circle-stroke-color": "#ffffff",
      },
    });
  } else {
    map.moveLayer("user-location-dot");
  }
}

function trySetMapLibreWorkerUrl(url: string): boolean {
  try {
    const libre = maplibregl as unknown as {
      setWorkerUrl?: (u: string) => void;
    };
    if (typeof libre.setWorkerUrl === "function") {
      libre.setWorkerUrl(url);
      return true;
    }
  } catch {
    // ESM namespace object is non-extensible; ignore and rely on UI notice.
  }
  return false;
}

export default function StationMap({
  stations,
  center = DEFAULT_CENTER,
  zoom = 11,
  selectedStationId,
  onSelectStation,
  onViewportChange,
  userLocation = null,
  locateRequestKey = 0,
  className = "h-[520px] w-full rounded-xl overflow-hidden",
}: StationMapProps) {
  const queryClient = useQueryClient();
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<LibreMap | null>(null);
  const geolocateRef = useRef<maplibregl.GeolocateControl | null>(null);
  const userMarkerRef = useRef<LibreMarker | null>(null);
  const popupRef = useRef<LibrePopup | null>(null);
  const popupRootRef = useRef<Root | null>(null);
  const viewportTimerRef = useRef<number | null>(null);
  const retryTimerRef = useRef<number | null>(null);
  const workerRetryAttemptedRef = useRef(false);
  const [mapInstanceKey, setMapInstanceKey] = useState(0);
  const [workerNotice, setWorkerNotice] = useState<{
    severity: "info" | "error";
    message: string;
  } | null>(null);

  const internalRef = useRef<{
    loaded: boolean;
    clusterMarkers: Map<string, LibreMarker>;
    stations: StationMapStation[];
    onSelectStation?: (station: StationMapStation) => void;
    onViewportChange?: (viewport: MapViewport) => void;
    userLocation: [number, number] | null;
    stationById: Map<string, StationMapStation>;
    lastPropCenter: [number, number];
    lastPropZoom: number;
  }>({
    loaded: false,
    clusterMarkers: new Map<string, LibreMarker>(),
    stations,
    onSelectStation,
    onViewportChange,
    userLocation: isValidCoords(userLocation) ? userLocation : null,
    stationById: new Map<string, StationMapStation>(),
    lastPropCenter: center,
    lastPropZoom: zoom,
  });

  const stationById = useMemo(() => {
    const lookup = new Map<string, StationMapStation>();
    for (const s of stations) lookup.set(String(s.id), s);
    return lookup;
  }, [stations]);

  const clearClusterMarkers = () => {
    const markers = internalRef.current.clusterMarkers;
    markers.forEach((marker) => marker.remove());
    markers.clear();
  };

  const syncUserMarker = (coords: [number, number] | null) => {
    const map = mapRef.current;
    if (!map) return;

    if (!isValidCoords(coords)) {
      userMarkerRef.current?.remove();
      userMarkerRef.current = null;
      return;
    }

    if (!userMarkerRef.current) {
      const el = document.createElement("div");
      el.setAttribute("aria-label", "Your location");
      el.style.width = "18px";
      el.style.height = "18px";
      el.style.borderRadius = "9999px";
      el.style.backgroundColor = "#2563eb";
      el.style.border = "3px solid #ffffff";
      el.style.boxShadow = "0 0 0 6px rgba(37, 99, 235, 0.28)";
      el.style.pointerEvents = "none";

      userMarkerRef.current = new maplibregl.Marker({ element: el })
        .setLngLat(coords)
        .addTo(map);
    } else {
      userMarkerRef.current.setLngLat(coords);
    }
  };

  const syncClusterPieMarkers = (map: LibreMap) => {
    if (!map.getLayer("clusters")) {
      clearClusterMarkers();
      return;
    }

    if (map.getZoom() <= NATIONAL_ZOOM_THRESHOLD) {
      clearClusterMarkers();
      return;
    }

    const features = map.queryRenderedFeatures(undefined, {
      layers: ["clusters"],
    });

    const clusterMarkers = internalRef.current.clusterMarkers;
    const nextKeys = new Set<string>();
    const source = map.getSource("stations") as GeoJSONSource | undefined;

    for (const feat of features || []) {
      if (feat.geometry?.type !== "Point") continue;
      const [lng, lat] = feat.geometry.coordinates as [number, number];
      const props = feat.properties || {};
      const clusterId = Number(props.cluster_id);
      const total = Number(props.point_count || 0);
      const hubCount = Number(props.hub_count || 0);
      if (!Number.isFinite(clusterId) || total <= 0) continue;

      const isHubCluster = hubCount > 0 && hubCount === total;
      const counts: Array<{ key: string; count: number }> = [];
      for (const key of BRAND_KEYS) {
        const c = Number(props[`cnt_${key}`] || 0);
        if (c > 0) counts.push({ key, count: c });
      }

      const sig = `${clusterId}:${total}:${isHubCluster ? "hub" : "stn"}:${counts
        .map((x) => `${x.key}:${x.count}`)
        .join(",")}`;
      const keyId = String(clusterId);
      nextKeys.add(keyId);

      const existing = clusterMarkers.get(keyId);
      if (existing && existing.getElement().dataset.sig === sig) {
        existing.setLngLat([lng, lat]);
        continue;
      }
      existing?.remove();

      const el = createClusterPieElement(counts, total, isHubCluster);
      el.dataset.sig = sig;
      el.addEventListener("click", (ev) => {
        ev.stopPropagation();
        if (!source) return;
        source.getClusterExpansionZoom(clusterId).then((expansionZoom) => {
          map.easeTo({ center: [lng, lat], zoom: expansionZoom });
        });
      });

      const marker = new maplibregl.Marker({ element: el })
        .setLngLat([lng, lat])
        .addTo(map);
      clusterMarkers.set(keyId, marker);
    }

    clusterMarkers.forEach((marker, keyId) => {
      if (!nextKeys.has(keyId)) {
        marker.remove();
        clusterMarkers.delete(keyId);
      }
    });
  };

  useEffect(() => {
    internalRef.current.stations = stations;
    internalRef.current.stationById = stationById;
  }, [stations, stationById]);

  useEffect(() => {
    internalRef.current.onSelectStation = onSelectStation;
  }, [onSelectStation]);

  useEffect(() => {
    internalRef.current.onViewportChange = onViewportChange;
  }, [onViewportChange]);

  useEffect(() => {
    const next = isValidCoords(userLocation) ? userLocation : null;
    internalRef.current.userLocation = next;
    syncUserMarker(next);

    const map = mapRef.current;
    if (!map || !internalRef.current.loaded) return;
    syncUserLocationLayer(map, next);
  }, [userLocation]);

  useEffect(() => {
    if (!locateRequestKey) return;
    const map = mapRef.current;
    if (!map) return;

    if (internalRef.current.userLocation) {
      map.easeTo({
        center: internalRef.current.userLocation,
        zoom: 13,
        duration: 500,
      });
      syncUserMarker(internalRef.current.userLocation);
      if (internalRef.current.loaded) {
        syncUserLocationLayer(map, internalRef.current.userLocation);
      }
      return;
    }

    geolocateRef.current?.trigger();
  }, [locateRequestKey]);

  const unmountPopupRoot = () => {
    const root = popupRootRef.current;
    popupRootRef.current = null;
    if (root) {
      queueMicrotask(() => root.unmount());
    }
  };

  const openStationPopup = (station: StationMapStation) => {
    const map = mapRef.current;
    if (!map) return;

    unmountPopupRoot();
    popupRef.current?.remove();

    const origin = internalRef.current.userLocation;
    const mountNode = document.createElement("div");
    mountNode.style.minWidth = "220px";
    mountNode.style.padding = "4px 2px";
    mountNode.style.color = "#111827";

    const root = createRoot(mountNode);
    flushSync(() => {
      root.render(
        <QueryClientProvider client={queryClient}>
          <PopupErrorBoundary resetKey={String(station.id)}>
            <StationPopup
              station={station}
              originLat={origin ? origin[1] : null}
              originLng={origin ? origin[0] : null}
            />
          </PopupErrorBoundary>
        </QueryClientProvider>
      );
    });
    popupRootRef.current = root;

    const popup = new maplibregl.Popup({
      closeButton: true,
      closeOnClick: true,
      maxWidth: "320px",
      offset: 16,
    })
      .setLngLat([station.lng, station.lat])
      .setDOMContent(mountNode)
      .addTo(map);

    popup.on("close", () => {
      unmountPopupRoot();
    });

    popupRef.current = popup;
    internalRef.current.onSelectStation?.(station);
  };

  const triggerManualWorkerRetry = () => {
    if (retryTimerRef.current !== null) {
      window.clearTimeout(retryTimerRef.current);
      retryTimerRef.current = null;
    }
    workerRetryAttemptedRef.current = false;
    const applied = trySetMapLibreWorkerUrl(WORKER_PROXY_URL);
    setWorkerNotice({
      severity: "info",
      message: applied
        ? "Retrying map worker via /api/map-worker..."
        : "Reloading map view...",
    });
    setMapInstanceKey((k) => k + 1);
  };

  useEffect(() => {
    const container = containerRef.current;
    if (!container || mapRef.current) return;

    let isMounted = true;
    let map: LibreMap | null = null;
    let handleStyleImageMissing: ((e: { id: string }) => void) | null = null;
    let syncLayers: (() => void) | null = null;
    let handleMoveEnd: (() => void) | null = null;
    let handleIdle: (() => void) | null = null;
    let handleStyleData: (() => void) | null = null;
    let handleMapError: ((e: { error?: { message?: string } }) => void) | null = null;

    // Register the proxy worker upfront so first load avoids gateway MIME failures.
    trySetMapLibreWorkerUrl(WORKER_PROXY_URL);

    const rawStyle = resolveMapStyle();

    void (async () => {
      let styleToUse: string | StyleSpecification = rawStyle;
      try {
        styleToUse = await loadSanitizedStyle(rawStyle);
      } catch {
        // Fall back to style URL if fetch is blocked by CORS or network.
      }

      if (!isMounted || !containerRef.current || mapRef.current) return;

      const createdMap = new maplibregl.Map({
        container: containerRef.current,
        style: styleToUse,
        center,
        zoom,
        minZoom: 2,
        attributionControl: { compact: true },
      });
      map = createdMap;

      createdMap.addControl(
        new maplibregl.NavigationControl({ showCompass: true }),
        "top-left"
      );

      const geolocate = new maplibregl.GeolocateControl({
        positionOptions: { enableHighAccuracy: true },
        trackUserLocation: true,
        showUserLocation: true,
        showAccuracyCircle: true,
      });

      geolocate.on("geolocate", (e) => {
        const coords: [number, number] = [e.coords.longitude, e.coords.latitude];
        internalRef.current.userLocation = coords;
        syncUserMarker(coords);
        if (internalRef.current.loaded) {
          syncUserLocationLayer(createdMap, coords);
        }
      });

      geolocate.on("error", (e) => {
        console.warn("Geolocation failed:", e.message);
      });

      geolocateRef.current = geolocate;
      createdMap.addControl(geolocate, "top-left");

      handleStyleImageMissing = (e: { id: string }) => {
        if (e.id.startsWith("brand-badge-")) {
          ensureBrandIcon(createdMap, e.id.replace("brand-badge-", ""));
          return;
        }
        if (e.id.startsWith("brand-dyn-")) {
          ensureDynamicBrandIcon(createdMap, e.id);
          return;
        }
        if (!createdMap.hasImage(e.id)) {
          createdMap.addImage(e.id, createEmptyImageData(), { pixelRatio: 1 });
        }
      };

      const emitViewport = () => {
        if (!internalRef.current.onViewportChange) return;
        const c = createdMap.getCenter();
        const b = createdMap.getBounds();
        const ne = b.getNorthEast();
        const zoomNow = createdMap.getZoom();
        const rawRadius = Math.round(haversineKm(c.lat, c.lng, ne.lat, ne.lng));
        const radiusKm =
          zoomNow <= NATIONAL_ZOOM_THRESHOLD
            ? 2800
            : Math.min(2800, Math.max(10, rawRadius));

        internalRef.current.onViewportChange({
          center: [c.lng, c.lat],
          zoom: zoomNow,
          radiusKm,
        });
      };

      syncLayers = () => {
        stripPoliticalLayers(createdMap);
        stripMapStyleNoise(createdMap);
        registerAllBrandIcons(createdMap, internalRef.current.stations);

        if (!createdMap.getSource("stations")) {
          const sourceSpec: GeoJSONSourceSpecification = {
            type: "geojson",
            data: toGeoJson(internalRef.current.stations),
            cluster: true,
            clusterMaxZoom: 13,
            clusterRadius: 52,
            clusterProperties:
              buildClusterPropertiesSpec() as GeoJSONSourceSpecification["clusterProperties"],
          };
          createdMap.addSource("stations", sourceSpec);

          createdMap.addLayer({
            id: "clusters",
            type: "circle",
            source: "stations",
            filter: ["has", "point_count"],
            paint: {
              "circle-color": "#0f766e",
              "circle-radius": 18,
              "circle-opacity": 0,
            },
          });

          createdMap.addLayer({
            id: "unclustered-point",
            type: "symbol",
            source: "stations",
            filter: ["!", ["has", "point_count"]],
            layout: {
              "icon-image": ["coalesce", ["get", "iconId"], "brand-badge-default"],
              "icon-size": [
                "interpolate",
                ["linear"],
                ["zoom"],
                4,
                0.55,
                9,
                0.72,
                12,
                0.92,
                15,
                1.05,
              ],
              "icon-allow-overlap": true,
              "icon-ignore-placement": true,
            },
          });

          createdMap.on("click", "unclustered-point", (e) => {
            const feat = e.features?.[0];
            if (!feat) return;

            const id = String(feat.properties?.id ?? feat.id ?? "");
            let match = internalRef.current.stationById.get(id);

            if (!match && feat.geometry?.type === "Point") {
              const [lng, lat] = feat.geometry.coordinates as [number, number];
              match = internalRef.current.stations.find(
                (s) => Math.abs(s.lng - lng) < 1e-5 && Math.abs(s.lat - lat) < 1e-5
              );
            }

            if (match) {
              openStationPopup(match);
            }
          });

          createdMap.on("mouseenter", "unclustered-point", () => {
            createdMap.getCanvas().style.cursor = "pointer";
          });
          createdMap.on("mouseleave", "unclustered-point", () => {
            createdMap.getCanvas().style.cursor = "";
          });
        }

        internalRef.current.loaded = true;
        if (isMounted) setWorkerNotice(null);
        const source = createdMap.getSource("stations") as GeoJSONSource | undefined;
        source?.setData(toGeoJson(internalRef.current.stations));
        syncUserLocationLayer(createdMap, internalRef.current.userLocation);
        syncUserMarker(internalRef.current.userLocation);
        requestAnimationFrame(() => syncClusterPieMarkers(createdMap));
      };

      handleMoveEnd = () => {
        if (!internalRef.current.loaded) return;
        syncClusterPieMarkers(createdMap);

        if (viewportTimerRef.current) window.clearTimeout(viewportTimerRef.current);
        viewportTimerRef.current = window.setTimeout(emitViewport, 350);
      };

      handleIdle = () => {
        if (internalRef.current.loaded) {
          syncClusterPieMarkers(createdMap);
        }
      };

      handleStyleData = () => {
        if (!internalRef.current.loaded) return;
        stripPoliticalLayers(createdMap);
        stripMapStyleNoise(createdMap);
      };

      handleMapError = (e: { error?: { message?: string } }) => {
        if (!isMounted) return;
        const msg = e?.error?.message ?? "";
        if (!msg) return;

        const lower = msg.toLowerCase();
        if (lower.includes("workerurl") || lower.includes("not extensible")) {
          workerRetryAttemptedRef.current = true;
          setWorkerNotice({
            severity: "error",
            message:
              "MapLibre worker URL cannot be overridden in this bundle. Station list remains available below.",
          });
          return;
        }

        console.warn("MapLibre error:", msg);

        const isWorkerFailure =
          lower.includes("worker") || lower.includes("module script");

        if (!isWorkerFailure) return;

        if (!workerRetryAttemptedRef.current) {
          workerRetryAttemptedRef.current = true;
          const applied = trySetMapLibreWorkerUrl(WORKER_PROXY_URL);
          setWorkerNotice({
            severity: "info",
            message: applied
              ? "Map worker blocked by gateway; /api/map-worker fallback registered. Click Retry Map to reinitialize."
              : "Map worker blocked by gateway; verify /api/map-worker on Azure Web App.",
          });
          return;
        }

        setWorkerNotice({
          severity: "error",
          message: "Map tile worker failed to load. Station list remains available below.",
        });
      };

      createdMap.on("styleimagemissing", handleStyleImageMissing);
      createdMap.on("load", syncLayers);
      createdMap.on("style.load", syncLayers);
      createdMap.on("moveend", handleMoveEnd);
      createdMap.on("idle", handleIdle);
      createdMap.on("styledata", handleStyleData);
      createdMap.on("error", handleMapError);

      mapRef.current = createdMap;
      if (internalRef.current.userLocation) {
        syncUserMarker(internalRef.current.userLocation);
      }
    })();

    return () => {
      isMounted = false;
      if (viewportTimerRef.current) window.clearTimeout(viewportTimerRef.current);
      if (retryTimerRef.current !== null) {
        window.clearTimeout(retryTimerRef.current);
        retryTimerRef.current = null;
      }
      if (map) {
        if (handleStyleImageMissing) map.off("styleimagemissing", handleStyleImageMissing);
        if (syncLayers) {
          map.off("load", syncLayers);
          map.off("style.load", syncLayers);
        }
        if (handleMoveEnd) map.off("moveend", handleMoveEnd);
        if (handleIdle) map.off("idle", handleIdle);
        if (handleStyleData) map.off("styledata", handleStyleData);
        if (handleMapError) map.off("error", handleMapError);
        map.remove();
      }
      clearClusterMarkers();
      geolocateRef.current = null;
      userMarkerRef.current?.remove();
      userMarkerRef.current = null;
      unmountPopupRoot();
      popupRef.current?.remove();
      popupRef.current = null;
      mapRef.current = null;
      internalRef.current.loaded = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mapInstanceKey]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !internalRef.current.loaded) return;
    registerAllBrandIcons(map, stations);
    const source = map.getSource("stations") as GeoJSONSource | undefined;
    source?.setData(toGeoJson(stations));
    requestAnimationFrame(() => syncClusterPieMarkers(map));
  }, [stations]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    const prevCenter = internalRef.current.lastPropCenter;
    const changedCenter =
      Math.abs(prevCenter[0] - center[0]) > 1e-4 ||
      Math.abs(prevCenter[1] - center[1]) > 1e-4;
    const changedZoom = Math.abs(internalRef.current.lastPropZoom - zoom) > 0.1;
    if (!changedCenter && !changedZoom) return;

    internalRef.current.lastPropCenter = center;
    internalRef.current.lastPropZoom = zoom;
    map.easeTo({ center, zoom, duration: 500 });
  }, [center, zoom]);

  useEffect(() => {
    if (!selectedStationId) return;
    const station = internalRef.current.stationById.get(String(selectedStationId));
    if (!station) return;
    mapRef.current?.easeTo({
      center: [station.lng, station.lat],
      zoom: 14,
      duration: 500,
    });
    openStationPopup(station);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedStationId, stationById]);

  return (
    <div className={`relative ${className}`}>
      <div ref={containerRef} className="h-full w-full" />
      {workerNotice && (
        <div
          role="status"
          className={`pointer-events-auto absolute top-3 left-1/2 z-20 flex -translate-x-1/2 items-center gap-3 rounded-lg border px-3.5 py-2 text-xs shadow-md backdrop-blur ${
            workerNotice.severity === "error"
              ? "border-amber-300 bg-amber-50/95 text-amber-950"
              : "border-slate-300 bg-white/95 text-slate-800"
          }`}
        >
          <span>{workerNotice.message}</span>
          <button
            type="button"
            onClick={triggerManualWorkerRetry}
            className="rounded bg-slate-900 px-2.5 py-1 font-medium text-white hover:bg-slate-700"
          >
            Retry Map
          </button>
        </div>
      )}
    </div>
  );
}