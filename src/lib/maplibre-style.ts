import type {
  FilterSpecification,
  LayerSpecification,
  Map as LibreMap,
  StyleSpecification,
} from "maplibre-gl";

const DEFAULT_STYLE_URL = "https://tiles.openfreemap.org/styles/bright";
const SAFE_FONT_STACK = ["Noto Sans Regular"];

const POLITICAL_LAYER_PATTERNS = [
  "boundary",
  "admin",
  "disputed",
  "state",
  "country",
  "province",
  "place_country",
  "place_state",
  "place_region",
];

const SHIELD_NOISE_PATTERNS = [
  "shield",
  "highway-shield",
  "highway_shield",
  "road_shield",
  "road-shield",
];

export function resolveMapStyle(): string {
  const envUrl = process.env.NEXT_PUBLIC_MAPLIBRE_STYLE_URL?.trim();
  return envUrl && envUrl.length > 0 ? envUrl : DEFAULT_STYLE_URL;
}

function hasNullFilterOperand(filter: unknown): boolean {
  if (filter === null || filter === undefined) return false;
  if (!Array.isArray(filter) || filter.length === 0) return false;

  const [op, ...args] = filter;
  if (typeof op === "string") {
    if (["==", "!=", "<", "<=", ">", ">="].includes(op)) {
      if (args.some((arg) => arg === null)) return true;
    }
    if (op === "in" || op === "!in") {
      if (args.slice(1).some((arg) => arg === null)) return true;
    }
  }

  return filter.some((item) => hasNullFilterOperand(item));
}

function isNoisyShieldLayer(layer: LayerSpecification): boolean {
  const id = String(layer.id || "").toLowerCase();
  const filter =
    "filter" in layer ? (layer.filter as FilterSpecification | unknown) : undefined;
  const matchesShield = SHIELD_NOISE_PATTERNS.some((token) => id.includes(token));
  return matchesShield && (filter === null || hasNullFilterOperand(filter));
}

export function stripPoliticalLayers(map: LibreMap): void {
  const style = map.getStyle();
  if (!style?.layers) return;

  for (const layer of style.layers) {
    const id = layer.id.toLowerCase();
    const sourceLayer =
      "source-layer" in layer && typeof layer["source-layer"] === "string"
        ? layer["source-layer"].toLowerCase()
        : "";

    const isPolitical = POLITICAL_LAYER_PATTERNS.some(
      (token) => id.includes(token) || sourceLayer.includes(token)
    );

    if (!isPolitical) continue;

    try {
      if (map.getLayer(layer.id)) {
        map.removeLayer(layer.id);
      }
    } catch {
      // Ignore layers already removed during style transitions.
    }
  }
}

export function stripMapStyleNoise(map: LibreMap): void {
  const style = map.getStyle();
  if (!style?.layers) return;

  for (const layer of style.layers) {
    if (!isNoisyShieldLayer(layer)) continue;

    try {
      if (map.getLayer(layer.id)) {
        map.removeLayer(layer.id);
      }
    } catch {
      // Ignore layers already removed during style transitions.
    }
  }
}

export function sanitizeStyleFilterNoise(
  spec: StyleSpecification
): StyleSpecification {
  if (!Array.isArray(spec.layers)) return spec;

  return {
    ...spec,
    layers: spec.layers.filter((layer) => !isNoisyShieldLayer(layer)),
  };
}

export function sanitizeStyleSpec(spec: StyleSpecification): StyleSpecification {
  const glyphs =
    typeof spec.glyphs === "string"
      ? spec.glyphs.replace(
          /Open Sans Regular,Arial Unicode MS Regular/gi,
          SAFE_FONT_STACK[0]
        )
      : spec.glyphs;

  const filteredSpec = sanitizeStyleFilterNoise({
    ...spec,
    glyphs,
  });

  const layers: LayerSpecification[] = (filteredSpec.layers ?? []).map(
    (layer) => {
      if (layer.type === "symbol" && layer.layout) {
        const currentFont = layer.layout["text-font"];
        const needsFontFix =
          Array.isArray(currentFont) &&
          currentFont.some((f) =>
            String(f).toLowerCase().includes("arial unicode ms")
          );
        if (needsFontFix) {
          return {
            ...layer,
            layout: {
              ...layer.layout,
              "text-font": SAFE_FONT_STACK,
            },
          } as LayerSpecification;
        }
      }
      return layer;
    }
  );

  return {
    ...filteredSpec,
    layers,
  };
}

export async function loadSanitizedStyle(
  styleUrl: string | StyleSpecification
): Promise<StyleSpecification> {
  if (typeof styleUrl !== "string") {
    return sanitizeStyleSpec(styleUrl);
  }
  const res = await fetch(styleUrl);
  if (!res.ok) {
    throw new Error(`Failed to fetch map style: ${res.status}`);
  }
  const spec = (await res.json()) as StyleSpecification;
  return sanitizeStyleSpec(spec);
}