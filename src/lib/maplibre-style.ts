import type { StyleSpecification } from "maplibre-gl";

/**
 * Fallback style using a minimal blank/landmass vector-ready specification.
 * Set NEXT_PUBLIC_MAPLIBRE_STYLE_URL to a vector style JSON (or PMTiles/self-hosted
 * style) for detailed roads without political boundaries.
 */
export const BORDERLESS_FALLBACK_STYLE: StyleSpecification = {
  version: 8,
  sources: {
    "canada-backdrop": {
      type: "geojson",
      data: {
        type: "FeatureCollection",
        features: [],
      },
    },
  },
  layers: [
    {
      id: "ocean-backdrop",
      type: "background",
      paint: {
        "background-color": "#eef3f7",
      },
    },
  ],
};

const POLITICAL_LAYER_PATTERN =
  /(boundary|border|admin|disputed|country|state|province|sovereignty|line-admin)/i;

/**
 * Strips political border lines and sovereignty/admin labels from a loaded vector style.
 */
export function stripPoliticalLayers(map: import("maplibre-gl").Map): void {
  const style = map.getStyle();
  if (!style?.layers) return;

  for (const layer of style.layers) {
    const id = layer.id ?? "";
    const sourceLayer =
      "source-layer" in layer && typeof layer["source-layer"] === "string"
        ? layer["source-layer"]
        : "";

    const isPolitical =
      POLITICAL_LAYER_PATTERN.test(id) || POLITICAL_LAYER_PATTERN.test(sourceLayer);

    if (isPolitical && map.getLayer(id)) {
      map.setLayoutProperty(id, "visibility", "none");
    }
  }
}

export function resolveMapStyle(): string | StyleSpecification {
  const envUrl = process.env.NEXT_PUBLIC_MAPLIBRE_STYLE_URL?.trim();
  if (envUrl) return envUrl;
  return "https://tiles.openfreemap.org/styles/bright";
}