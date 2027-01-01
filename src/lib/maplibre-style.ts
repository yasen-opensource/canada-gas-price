import type { FilterSpecification, LayerSpecification, StyleSpecification } from "maplibre-gl";

const SAFE_FONT_STACK = ["Noto Sans Regular"];

function hasNullNumericFilter(filter: unknown): boolean {
  if (!Array.isArray(filter)) return false;
  const [op, a, b] = filter;
  if (
    (op === "==" || op === "!=" || op === "<" || op === "<=" || op === ">" || op === ">=") &&
    (a === null || b === null)
  ) {
    return true;
  }
  return filter.some((item) => hasNullNumericFilter(item));
}

export function sanitizeStyleSpec(style: StyleSpecification): StyleSpecification {
  const glyphs =
    typeof style.glyphs === "string"
      ? style.glyphs.replace("{fontstack}", SAFE_FONT_STACK[0])
      : style.glyphs;

  const layers: LayerSpecification[] = (style.layers ?? [])
    .filter((layer) => {
      const id = layer.id.toLowerCase();
      if (id.includes("shield") && hasNullNumericFilter(layer.filter)) {
        return false;
      }
      return true;
    })
    .map((layer) => {
      if (layer.type === "symbol" && layer.layout && "text-font" in layer.layout) {
        return {
          ...layer,
          layout: {
            ...layer.layout,
            "text-font": SAFE_FONT_STACK,
          },
        } as LayerSpecification;
      }
      return layer;
    });

  return {
    ...style,
    glyphs,
    layers,
  };
}

export async function loadSanitizedStyle(styleUrl: string | StyleSpecification): Promise<StyleSpecification> {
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