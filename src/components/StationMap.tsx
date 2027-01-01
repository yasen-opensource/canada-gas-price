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
      .map((s) => ({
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
        },
      })),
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
      offset: 14,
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

    const syncLayers = () => {
      stripPoliticalLayers(map);

      if (!map.getSource("stations")) {
        map.addSource("stations", {
          type: "geojson",
          data: toGeoJson(stationsRef.current),
          cluster: true,
          clusterMaxZoom: 13,
          clusterRadius: 45,
        });

        map.addLayer({
          id: "clusters",
          type: "circle",
          source: "stations",
          filter: ["has", "point_count"],
          paint: {
            "circle-color": "#0f766e",
            "circle-radius": [
              "step",
              ["get", "point_count"],
              18,
              20,
              24,
              100,
              30,
            ],
            "circle-stroke-width": 2,
            "circle-stroke-color": "#ffffff",
          },
        });

        map.addLayer({
          id: "cluster-count",
          type: "symbol",
          source: "stations",
          filter: ["has", "point_count"],
          layout: {
            "text-field": "{point_count_abbreviated}",
            "text-size": 12,
          },
          paint: {
            "text-color": "#ffffff",
          },
        });

        map.addLayer({
          id: "unclustered-point",
          type: "circle",
          source: "stations",
          filter: ["!", ["has", "point_count"]],
          paint: {
            "circle-color": "#059669",
            "circle-radius": 8,
            "circle-stroke-width": 2,
            "circle-stroke-color": "#ffffff",
          },
        });

        map.on("click", "clusters", (e) => {
          const features = map.queryRenderedFeatures(e.point, {
            layers: ["clusters"],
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
        });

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

        map.on("mouseenter", "clusters", () => {
          map.getCanvas().style.cursor = "pointer";
        });
        map.on("mouseleave", "clusters", () => {
          map.getCanvas().style.cursor = "";
        });
        map.on("mouseenter", "unclustered-point", () => {
          map.getCanvas().style.cursor = "pointer";
        });
        map.on("mouseleave", "unclustered-point", () => {
          map.getCanvas().style.cursor = "";
        });
      }

      loadedRef.current = true;
      const source = map.getSource("stations") as GeoJSONSource | undefined;
      source?.setData(toGeoJson(stationsRef.current));
      syncUserLocationLayer(map, userLocationRef.current);
      syncUserMarker(userLocationRef.current);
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

    map.on("load", syncLayers);
    map.on("style.load", syncLayers);
    map.on("styledata", handleStyleData);

    mapRef.current = map;
    if (userLocationRef.current) {
      syncUserMarker(userLocationRef.current);
    }

    return () => {
      cancelled = true;
      map.off("load", syncLayers);
      map.off("style.load", syncLayers);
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