"use client";

import React, { useEffect, useMemo, useRef } from "react";
import * as maplibregl from "maplibre-gl";
import type {
  GeoJSONSource,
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
  resolveMapStyle,
  sanitizeStyleSpec,
  stripPoliticalLayers,
} from "@/lib/maplibre-style";
import type { Station } from "@/lib/types";

export type StationMapProps = {
  stations: Station[];
  center?: [number, number]; // [lng, lat]
  zoom?: number;
  selectedStationId?: string | null;
  onSelectStation?: (station: Station) => void;
  userLocation?: [number, number] | null; // [lng, lat]
  locateRequestKey?: number;
  className?: string;
};

const DEFAULT_CENTER: [number, number] = [-73.5673, 45.5017]; // Montreal [lng, lat]
const WORKER_URL = "/maplibre-gl-worker.mjs";

type BrandTheme = {
  key: string;
  label: string;
  bg: string;
  fg: string;
  ring: string;
  fontSize?: number;
};

const BRAND_THEMES: Record<string, BrandTheme> = {
  "petro-canada": {
    key: "petro-canada",
    label: "PC",
    bg: "#d71920",
    fg: "#ffffff",
    ring: "#ffffff",
    fontSize: 22,
  },
  esso: {
    key: "esso",
    label: "Esso",
    bg: "#ffffff",
    fg: "#e11d48",
    ring: "#1d4ed8",
    fontSize: 18,
  },
  shell: {
    key: "shell",
    label: "Shell",
    bg: "#fbbf24",
    fg: "#dc2626",
    ring: "#dc2626",
    fontSize: 16,
  },
  ultramar: {
    key: "ultramar",
    label: "U",
    bg: "#1e3a8a",
    fg: "#ffffff",
    ring: "#f97316",
    fontSize: 24,
  },
  irving: {
    key: "irving",
    label: "IRV",
    bg: "#1d4ed8",
    fg: "#ffffff",
    ring: "#dc2626",
    fontSize: 17,
  },
  costco: {
    key: "costco",
    label: "COSTCO",
    bg: "#e11d48",
    fg: "#ffffff",
    ring: "#1d4ed8",
    fontSize: 11,
  },
  "canadian-tire": {
    key: "canadian-tire",
    label: "CT",
    bg: "#dc2626",
    fg: "#ffffff",
    ring: "#16a34a",
    fontSize: 22,
  },
  mobil: {
    key: "mobil",
    label: "Mobil",
    bg: "#ffffff",
    fg: "#1d4ed8",
    ring: "#dc2626",
    fontSize: 16,
  },
  chevron: {
    key: "chevron",
    label: "CHV",
    bg: "#1d4ed8",
    fg: "#ffffff",
    ring: "#dc2626",
    fontSize: 17,
  },
  husky: {
    key: "husky",
    label: "HSK",
    bg: "#b91c1c",
    fg: "#ffffff",
    ring: "#ffffff",
    fontSize: 17,
  },
  pioneer: {
    key: "pioneer",
    label: "PNR",
    bg: "#eab308",
    fg: "#111827",
    ring: "#ffffff",
    fontSize: 17,
  },
  couche: {
    key: "couche",
    label: "CT",
    bg: "#dc2626",
    fg: "#fef08a",
    ring: "#ffffff",
    fontSize: 21,
  },
  default: {
    key: "default",
    label: "⛽",
    bg: "#059669",
    fg: "#ffffff",
    ring: "#ffffff",
    fontSize: 22,
  },
};

const BRAND_KEYS = Object.keys(BRAND_THEMES);

function resolveBrandKey(brand?: string, name?: string): string {
  const raw = `${brand || ""} ${name || ""}`.toLowerCase();
  if (raw.includes("petro-canada") || raw.includes("petro canada")) return "petro-canada";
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
    const imgData = createCircularBrandImage(BRAND_THEMES[resolvedKey]);
    map.addImage(iconId, imgData, { pixelRatio: 2 });
  }
  return iconId;
}

function registerAllBrandIcons(map: LibreMap) {
  for (const key of BRAND_KEYS) {
    ensureBrandIcon(map, key);
  }
}

function buildClusterPropertiesSpec(): Record<string, unknown> {
  const props: Record<string, unknown> = {};
  for (const key of BRAND_KEYS) {
    props[`cnt_${key}`] = [
      "+",
      ["case", ["==", ["get", "brandKey"], key], 1, 0],
    ];
  }
  return props;
}

function createClusterPieImage(
  counts: Array<{ key: string; count: number }>,
  total: number
): ImageData {
  const size = 148; // 2x Retina -> 74x74 logical px
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d");
  if (!ctx) return new ImageData(size, size);

  const cx = size / 2;
  const cy = size / 2;
  const outerR = 64;
  const safeTotal = Math.max(
    1,
    counts.reduce((sum, item) => sum + item.count, 0) || total
  );

  // 外阴影
  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy + 2, outerR, 0, Math.PI * 2);
  ctx.fillStyle = "rgba(15, 23, 42, 0.25)";
  ctx.fill();
  ctx.restore();

  // 按品牌数量比例绘制扇面
  let startAngle = -Math.PI / 2;
  for (const item of counts) {
    if (item.count <= 0) continue;
    const theme = BRAND_THEMES[item.key] || BRAND_THEMES.default;
    const sliceAngle = (item.count / safeTotal) * Math.PI * 2;
    const endAngle = startAngle + sliceAngle;

    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.arc(cx, cy, outerR, startAngle, endAngle);
    ctx.closePath();
    ctx.fillStyle = theme.bg;
    ctx.fill();

    // 扇面分隔线
    if (counts.length > 1) {
      ctx.lineWidth = 2.5;
      ctx.strokeStyle = "#ffffff";
      ctx.stroke();
    }

    // 在扇面外环中点绘制对应品牌小徽标
    const midAngle = startAngle + sliceAngle / 2;
    const badgeR = outerR * 0.69;
    const bx = cx + Math.cos(midAngle) * badgeR;
    const by = cy + Math.sin(midAngle) * badgeR;
    const miniR = sliceAngle < 0.65 ? 11 : 15;

    ctx.beginPath();
    ctx.arc(bx, by, miniR, 0, Math.PI * 2);
    ctx.fillStyle = theme.bg;
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = theme.ring;
    ctx.stroke();

    ctx.fillStyle = theme.fg;
    const miniFont =
      theme.label.length > 4 ? 7 : theme.label.length > 2 ? 9 : 12;
    ctx.font = `800 ${miniFont}px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(theme.label, bx, by + 0.5);

    startAngle = endAngle;
  }

  // 外圈白边
  ctx.beginPath();
  ctx.arc(cx, cy, outerR, 0, Math.PI * 2);
  ctx.lineWidth = 4;
  ctx.strokeStyle = "#ffffff";
  ctx.stroke();

  // 中心总数圆章（同时显示聚合数量）
  const centerR = 23;
  ctx.beginPath();
  ctx.arc(cx, cy, centerR, 0, Math.PI * 2);
  ctx.fillStyle = "#0f172a";
  ctx.fill();
  ctx.lineWidth = 3;
  ctx.strokeStyle = "#ffffff";
  ctx.stroke();

  const countText = total >= 1000 ? `${Math.round(total / 1000)}k` : String(total);
  ctx.fillStyle = "#ffffff";
  ctx.font = `800 ${countText.length >= 3 ? 15 : 19}px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(countText, cx, cy + 1);

  return ctx.getImageData(0, 0, size, size);
}

class PopupErrorBoundary extends React.Component<
  { children: React.ReactNode },
  { error: Error | null }
> {
  state = { error: null as Error | null };

  static getDerivedStateFromError(error: Error) {
    return { error };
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

function toGeoJson(
  stations: Station[]
): GeoJSON.FeatureCollection<GeoJSON.Point, Record<string, unknown>> {
  return {
    type: "FeatureCollection",
    features: stations
      .filter((s) => Number.isFinite(s.lat) && Number.isFinite(s.lng))
      .map((s) => {
        const brandKey = resolveBrandKey(s.brand, s.name);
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
            iconId: `brand-badge-${brandKey}`,
          },
        };
      }),
  };
}

function syncUserLocationLayer(
  map: LibreMap,
  coords: [number, number] | null
) {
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

export default function StationMap({
  stations,
  center = DEFAULT_CENTER,
  zoom = 11,
  selectedStationId,
  onSelectStation,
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
  const loadedRef = useRef(false);
  const pieSignatureRef = useRef<string>("");

  const stationsRef = useRef<Station[]>(stations);
  const onSelectStationRef = useRef(onSelectStation);
  const userLocationRef = useRef<[number, number] | null>(userLocation);

  const stationById = useMemo(() => {
    const map = new Map<string, Station>();
    for (const s of stations) map.set(String(s.id), s);
    return map;
  }, [stations]);

  const stationByIdRef = useRef(stationById);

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

  const syncClusterPieIcons = (map: LibreMap) => {
    if (!map.getLayer("clusters")) return;
    const features = map.queryRenderedFeatures(undefined, {
      layers: ["clusters"],
    });
    if (!features || features.length === 0) return;

    let changed = false;
    const nextSignatureParts: string[] = [];

    for (const feat of features) {
      const props = feat.properties || {};
      const pointCount = Number(props.point_count || 0);
      if (pointCount <= 0) continue;

      const counts: Array<{ key: string; count: number }> = [];
      for (const key of BRAND_KEYS) {
        const c = Number(props[`cnt_${key}`] || 0);
        if (c > 0) counts.push({ key, count: c });
      }
      counts.sort((a, b) => b.count - a.count);

      const sig = `${pointCount}|${counts.map((x) => `${x.key}:${x.count}`).join(",")}`;
      const iconId = `cluster-pie-${sig}`;
      nextSignatureParts.push(iconId);

      if (!map.hasImage(iconId)) {
        const imgData = createClusterPieImage(counts, pointCount);
        map.addImage(iconId, imgData, { pixelRatio: 2 });
        changed = true;
      }
    }

    const joined = nextSignatureParts.sort().join(";");
    if (changed || joined !== pieSignatureRef.current) {
      pieSignatureRef.current = joined;
      if (map.getLayer("cluster-pie")) {
        map.setLayoutProperty("cluster-pie", "icon-image", [
          "concat",
          "cluster-pie-",
          ["to-string", ["get", "point_count"]],
          "|",
          [
            "concat",
            [
              "case",
              [">", ["coalesce", ["get", "cnt_petro-canada"], 0], 0],
              ["concat", "petro-canada:", ["to-string", ["get", "cnt_petro-canada"]], ","],
              "",
            ],
            [
              "case",
              [">", ["coalesce", ["get", "cnt_esso"], 0], 0],
              ["concat", "esso:", ["to-string", ["get", "cnt_esso"]], ","],
              "",
            ],
            [
              "case",
              [">", ["coalesce", ["get", "cnt_shell"], 0], 0],
              ["concat", "shell:", ["to-string", ["get", "cnt_shell"]], ","],
              "",
            ],
            [
              "case",
              [">", ["coalesce", ["get", "cnt_ultramar"], 0], 0],
              ["concat", "ultramar:", ["to-string", ["get", "cnt_ultramar"]], ","],
              "",
            ],
            [
              "case",
              [">", ["coalesce", ["get", "cnt_irving"], 0], 0],
              ["concat", "irving:", ["to-string", ["get", "cnt_irving"]], ","],
              "",
            ],
            [
              "case",
              [">", ["coalesce", ["get", "cnt_costco"], 0], 0],
              ["concat", "costco:", ["to-string", ["get", "cnt_costco"]], ","],
              "",
            ],
            [
              "case",
              [">", ["coalesce", ["get", "cnt_canadian-tire"], 0], 0],
              ["concat", "canadian-tire:", ["to-string", ["get", "cnt_canadian-tire"]], ","],
              "",
            ],
            [
              "case",
              [">", ["coalesce", ["get", "cnt_mobil"], 0], 0],
              ["concat", "mobil:", ["to-string", ["get", "cnt_mobil"]], ","],
              "",
            ],
            [
              "case",
              [">", ["coalesce", ["get", "cnt_chevron"], 0], 0],
              ["concat", "chevron:", ["to-string", ["get", "cnt_chevron"]], ","],
              "",
            ],
            [
              "case",
              [">", ["coalesce", ["get", "cnt_husky"], 0], 0],
              ["concat", "husky:", ["to-string", ["get", "cnt_husky"]], ","],
              "",
            ],
            [
              "case",
              [">", ["coalesce", ["get", "cnt_pioneer"], 0], 0],
              ["concat", "pioneer:", ["to-string", ["get", "cnt_pioneer"]], ","],
              "",
            ],
            [
              "case",
              [">", ["coalesce", ["get", "cnt_couche"], 0], 0],
              ["concat", "couche:", ["to-string", ["get", "cnt_couche"]], ","],
              "",
            ],
            [
              "case",
              [">", ["coalesce", ["get", "cnt_default"], 0], 0],
              ["concat", "default:", ["to-string", ["get", "cnt_default"]], ","],
              "",
            ],
          ],
        ]);
      }
    }
  };

  useEffect(() => {
    stationsRef.current = stations;
    stationByIdRef.current = stationById;
  }, [stations, stationById]);

  useEffect(() => {
    onSelectStationRef.current = onSelectStation;
  }, [onSelectStation]);

  useEffect(() => {
    const next = isValidCoords(userLocation) ? userLocation : null;
    userLocationRef.current = next;
    syncUserMarker(next);

    const map = mapRef.current;
    if (!map || !loadedRef.current) return;
    syncUserLocationLayer(map, next);
  }, [userLocation]);

  useEffect(() => {
    if (!locateRequestKey) return;
    const map = mapRef.current;
    if (!map) return;

    if (userLocationRef.current) {
      map.easeTo({ center: userLocationRef.current, zoom: 13, duration: 500 });
      syncUserMarker(userLocationRef.current);
      if (loadedRef.current) {
        syncUserLocationLayer(map, userLocationRef.current);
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

  const openStationPopup = (station: Station) => {
    const map = mapRef.current;
    if (!map) return;

    unmountPopupRoot();
    popupRef.current?.remove();

    const mountNode = document.createElement("div");
    mountNode.style.minWidth = "220px";
    mountNode.style.padding = "4px 2px";
    mountNode.style.color = "#111827";

    const root = createRoot(mountNode);
    flushSync(() => {
      root.render(
        <QueryClientProvider client={queryClient}>
          <PopupErrorBoundary>
            <StationPopup station={station} />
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
    onSelectStationRef.current?.(station);
  };

  useEffect(() => {
    const container = containerRef.current;
    if (!container || mapRef.current) return;

    if (typeof maplibregl.setWorkerUrl === "function") {
      maplibregl.setWorkerUrl(WORKER_URL);
    }

    const resolvedStyle = resolveMapStyle();
    const map = new maplibregl.Map({
      container,
      style: resolvedStyle,
      center,
      zoom,
      attributionControl: { compact: true },
    });

    map.addControl(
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
      userLocationRef.current = coords;
      syncUserMarker(coords);
      if (loadedRef.current) {
        syncUserLocationLayer(map, coords);
      }
    });

    geolocate.on("error", (e) => {
      console.warn("Geolocation failed:", e.message);
    });

    geolocateRef.current = geolocate;
    map.addControl(geolocate, "top-left");

    const handleStyleImageMissing = (e: { id: string }) => {
      if (e.id.startsWith("brand-badge-")) {
        ensureBrandIcon(map, e.id.replace("brand-badge-", ""));
      } else if (e.id.startsWith("cluster-pie-")) {
        const rest = e.id.replace("cluster-pie-", "");
        const [countPart, listPart = ""] = rest.split("|");
        const total = Number(countPart) || 1;
        const counts = listPart
          .split(",")
          .filter(Boolean)
          .map((pair) => {
            const [key, num] = pair.split(":");
            return { key: key || "default", count: Number(num) || 1 };
          });
        map.addImage(e.id, createClusterPieImage(counts, total), {
          pixelRatio: 2,
        });
      }
    };

    const handleClusterClick = (e: maplibregl.MapLayerMouseEvent) => {
      const features = map.queryRenderedFeatures(e.point, {
        layers: ["clusters", "cluster-pie"],
      });
      const clusterId = features[0]?.properties?.cluster_id;
      const source = map.getSource("stations") as GeoJSONSource | undefined;
      if (!source || clusterId == null) return;

      source.getClusterExpansionZoom(clusterId).then((expansionZoom) => {
        const geom = features[0]?.geometry;
        if (geom?.type === "Point") {
          map.easeTo({
            center: geom.coordinates as [number, number],
            zoom: expansionZoom,
          });
        }
      });
    };

    const syncLayers = () => {
      stripPoliticalLayers(map);
      registerAllBrandIcons(map);

      if (!map.getSource("stations")) {
        map.addSource("stations", {
          type: "geojson",
          data: toGeoJson(stationsRef.current),
          cluster: true,
          clusterMaxZoom: 13,
          clusterRadius: 52,
          clusterProperties: buildClusterPropertiesSpec(),
        } as maplibregl.GeoJSONSourceSpecification);

        // 兜底圆圈（在扇面图标尚未生成前显示）
        map.addLayer({
          id: "clusters",
          type: "circle",
          source: "stations",
          filter: ["has", "point_count"],
          paint: {
            "circle-color": "#0f766e",
            "circle-radius": 24,
            "circle-stroke-width": 2,
            "circle-stroke-color": "#ffffff",
          },
        });

        // 按品牌占比分割的扇面饼图 + 中心总数
        map.addLayer({
          id: "cluster-pie",
          type: "symbol",
          source: "stations",
          filter: ["has", "point_count"],
          layout: {
            "icon-image": "brand-badge-default",
            "icon-size": [
              "interpolate",
              ["linear"],
              ["zoom"],
              6,
              0.72,
              10,
              0.92,
              13,
              1.05,
            ],
            "icon-allow-overlap": true,
            "icon-ignore-placement": true,
          },
        });

        // 单个未聚合站点：圆形品牌 Logo
        map.addLayer({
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

        map.on("click", "clusters", handleClusterClick);
        map.on("click", "cluster-pie", handleClusterClick);

        map.on("click", "unclustered-point", (e) => {
          const feat = e.features?.[0];
          if (!feat) return;

          const id = String(feat.properties?.id ?? feat.id ?? "");
          let match = stationByIdRef.current.get(id);

          if (!match && feat.geometry?.type === "Point") {
            const [lng, lat] = feat.geometry.coordinates as [number, number];
            match = stationsRef.current.find(
              (s) => Math.abs(s.lng - lng) < 1e-5 && Math.abs(s.lat - lat) < 1e-5
            );
          }

          if (match) {
            openStationPopup(match);
          }
        });

        for (const layerId of ["clusters", "cluster-pie", "unclustered-point"]) {
          map.on("mouseenter", layerId, () => {
            map.getCanvas().style.cursor = "pointer";
          });
          map.on("mouseleave", layerId, () => {
            map.getCanvas().style.cursor = "";
          });
        }
      }

      loadedRef.current = true;
      const source = map.getSource("stations") as GeoJSONSource | undefined;
      source?.setData(toGeoJson(stationsRef.current));
      syncUserLocationLayer(map, userLocationRef.current);
      syncUserMarker(userLocationRef.current);
      requestAnimationFrame(() => syncClusterPieIcons(map));
    };

    const handleMoveEnd = () => {
      if (loadedRef.current) {
        syncClusterPieIcons(map);
      }
    };

    const handleStyleData = () => {
      if (loadedRef.current) stripPoliticalLayers(map);
    };

    let cancelled = false;
    let styleSanitized = false;

    if (typeof resolvedStyle === "string") {
      fetch(resolvedStyle)
        .then((res) => (res.ok ? res.json() : null))
        .then((spec: StyleSpecification | null) => {
          if (cancelled || !spec || styleSanitized) return;
          styleSanitized = true;
          map.setStyle(sanitizeStyleSpec(spec));
        })
        .catch(() => {
          // Keep initial style URL if fetch fails
        });
    }

    map.on("styleimagemissing", handleStyleImageMissing);
    map.on("load", syncLayers);
    map.on("style.load", syncLayers);
    map.on("moveend", handleMoveEnd);
    map.on("styledata", handleStyleData);

    mapRef.current = map;
    if (userLocationRef.current) {
      syncUserMarker(userLocationRef.current);
    }

    return () => {
      cancelled = true;
      map.off("styleimagemissing", handleStyleImageMissing);
      map.off("load", syncLayers);
      map.off("style.load", syncLayers);
      map.off("moveend", handleMoveEnd);
      map.off("styledata", handleStyleData);
      geolocateRef.current = null;
      userMarkerRef.current?.remove();
      userMarkerRef.current = null;
      unmountPopupRoot();
      popupRef.current?.remove();
      popupRef.current = null;
      map.remove();
      mapRef.current = null;
      loadedRef.current = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !loadedRef.current) return;
    const source = map.getSource("stations") as GeoJSONSource | undefined;
    source?.setData(toGeoJson(stations));
    requestAnimationFrame(() => syncClusterPieIcons(map));
  }, [stations]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    map.easeTo({ center, zoom, duration: 500 });
  }, [center, zoom]);

  useEffect(() => {
    if (!selectedStationId) return;
    const station = stationByIdRef.current.get(String(selectedStationId));
    if (!station) return;
    mapRef.current?.easeTo({
      center: [station.lng, station.lat],
      zoom: 14,
      duration: 500,
    });
    openStationPopup(station);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedStationId, stationById]);

  return <div ref={containerRef} className={className} />;
}