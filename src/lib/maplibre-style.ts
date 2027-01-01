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

export function resolveMapStyle(): string {
  const envUrl = process.env.NEXT_PUBLIC_MAPLIBRE_STYLE_URL?.trim();
  return envUrl && envUrl.length > 0 ? envUrl : DEFAULT_STYLE_URL;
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

    if (isPolitical && map.getLayer(layer.id)) {
      map.removeLayer(layer.id);
    }
  }
}

function hasNullComparison(filter: FilterSpecification | unknown): boolean {
  if (!Array.isArray(filter)) return false;
  const [op, a, b] = filter;
  if (
    typeof op === "string" &&
    ["==", "!=", "<", "<=", ">", ">="].includes(op) &&
    (a === null || b === null)
  ) {
    return true;
  }
  return filter.some((item) => hasNullComparison(item));
}

export function sanitizeStyleSpec(spec: StyleSpecification): StyleSpecification {
  const glyphs =
    typeof spec.glyphs === "string"
      ? spec.glyphs.replace(
          /Open Sans Regular,Arial Unicode MS Regular/gi,
          SAFE_FONT_STACK[0]
        )
      : spec.glyphs;

  const layers: LayerSpecification[] = (spec.layers ?? [])
    .filter((layer) => {
        const id = layer.id.toLowerCase();
        const filter = "filter" in layer ? layer.filter : undefined;
        if (id.includes("shield") && hasNullComparison(filter)) {
        return false;
        }
        return true;
    })
    .map((layer) => {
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
    });

  return {
    ...spec,
    glyphs,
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