"use client";

import { useEffect, useMemo, useRef } from "react";
import * as maplibregl from "maplibre-gl";
import type {
  Map as LibreMap,
  Popup as LibrePopup,
  GeoJSONSource,
} from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import { QueryClientProvider, useQueryClient } from "@tanstack/react-query";
import { createRoot, type Root } from "react-dom/client";
import { flushSync } from "react-dom";
import StationPopup from "@/components/StationPopup";
import { resolveMapStyle, stripPoliticalLayers } from "@/lib/maplibre-style";
import type { Station } from "@/lib/types";

export type StationMapProps = {
  stations: Station[];
  center?: [number, number]; // [lng, lat]
  zoom?: number;
  selectedStationId?: string | null;
  onSelectStation?: (station: Station) => void;
  className?: string;
};

const DEFAULT_CENTER: [number, number] = [-73.5673, 45.5017]; // Montreal [lng, lat]
const WORKER_URL = "/maplibre-gl-worker.mjs";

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

export default function StationMap({
  stations,
  center = DEFAULT_CENTER,
  zoom = 11,
  selectedStationId,
  onSelectStation,
  className = "h-[520px] w-full rounded-xl overflow-hidden",
}: StationMapProps) {
  const queryClient = useQueryClient();
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<LibreMap | null>(null);
  const popupRef = useRef<LibrePopup | null>(null);
  const popupRootRef = useRef<Root | null>(null);
  const loadedRef = useRef(false);

  const stationsRef = useRef<Station[]>(stations);
  const onSelectStationRef = useRef(onSelectStation);

  const stationById = useMemo(() => {
    const map = new Map<string, Station>();
    for (const s of stations) map.set(String(s.id), s);
    return map;
  }, [stations]);

  const stationByIdRef = useRef(stationById);

  useEffect(() => {
    stationsRef.current = stations;
    stationByIdRef.current = stationById;
  }, [stations, stationById]);

  useEffect(() => {
    onSelectStationRef.current = onSelectStation;
  }, [onSelectStation]);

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
          <StationPopup station={station} />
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

  // Initialize MapLibre GL JS once
  useEffect(() => {
    const container = containerRef.current;
    if (!container || mapRef.current) return;

    // Point worker explicitly to /public/maplibre-gl-worker.mjs for Turbopack
    if (typeof maplibregl.setWorkerUrl === "function") {
      maplibregl.setWorkerUrl(WORKER_URL);
    }

    const map = new maplibregl.Map({
      container,
      style: resolveMapStyle(),
      center,
      zoom,
      attributionControl: { compact: true },
    });

    map.addControl(
      new maplibregl.NavigationControl({ showCompass: true }),
      "top-left"
    );
    map.addControl(
      new maplibregl.GeolocateControl({
        positionOptions: { enableHighAccuracy: true },
        trackUserLocation: false,
      }),
      "top-left"
    );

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

          // Fallback by coordinate proximity if feature id/property didn't match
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
    };

    map.on("load", syncLayers);
    map.on("styledata", () => {
      if (loadedRef.current) stripPoliticalLayers(map);
    });

    mapRef.current = map;

    return () => {
      unmountPopupRoot();
      popupRef.current?.remove();
      popupRef.current = null;
      map.remove();
      mapRef.current = null;
      loadedRef.current = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Update GeoJSON source whenever stations change
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !loadedRef.current) return;
    const source = map.getSource("stations") as GeoJSONSource | undefined;
    source?.setData(toGeoJson(stations));
  }, [stations]);

  // Center updates
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    map.easeTo({ center, zoom, duration: 500 });
  }, [center, zoom]);

  // Programmatic selection (e.g. from "Nearby stations" list)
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