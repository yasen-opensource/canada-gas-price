import fs from "node:fs/promises";
import path from "node:path";

type RegionCodeLower =
  | "ab"
  | "bc"
  | "mb"
  | "nb"
  | "nl"
  | "ns"
  | "nt"
  | "nu"
  | "on"
  | "pe"
  | "qc"
  | "sk"
  | "yt";

type BBoxSpec = {
  region: RegionCodeLower;
  label: string;
  bbox: [number, number, number, number]; // [south, west, north, east]
};

const REGION_BOXES: BBoxSpec[] = [
  // BC
  { region: "bc", label: "Lower Mainland / Fraser Valley", bbox: [48.95, -123.65, 49.55, -121.6] },
  { region: "bc", label: "Vancouver Island", bbox: [48.3, -125.6, 50.1, -123.2] },
  { region: "bc", label: "Interior / Hwy 1 & 97", bbox: [49.0, -122.5, 56.2, -118.2] },

  // AB
  { region: "ab", label: "Calgary - Edmonton Corridor", bbox: [50.75, -114.6, 53.9, -113.0] },
  { region: "ab", label: "North / Peace / Fort McMurray", bbox: [54.0, -119.8, 59.8, -110.2] },

  // SK
  { region: "sk", label: "Regina / Saskatoon / Trans-Canada", bbox: [49.5, -109.9, 53.6, -101.5] },

  // MB
  { region: "mb", label: "Winnipeg / Brandon / South", bbox: [49.0, -101.8, 55.2, -95.0] },

  // ON
  { region: "on", label: "GTA / Golden Horseshoe / SW", bbox: [42.1, -83.2, 44.6, -78.3] },
  { region: "on", label: "Ottawa / Kingston / East", bbox: [44.1, -77.5, 46.2, -74.3] },
  { region: "on", label: "North / Sudbury / Thunder Bay", bbox: [46.0, -90.5, 49.8, -79.5] },

  // QC
  { region: "qc", label: "Greater Montreal / Montérégie", bbox: [45.0, -74.4, 45.95, -72.8] },
  { region: "qc", label: "Quebec City / Chaudière / Mauricie", bbox: [46.2, -73.2, 47.4, -70.2] },
  { region: "qc", label: "Outaouais / Saguenay / Rimouski", bbox: [45.3, -76.5, 49.2, -67.8] },

  // NB
  { region: "nb", label: "Moncton / Fredericton / Saint John", bbox: [45.0, -67.9, 47.9, -64.3] },

  // NS
  { region: "ns", label: "Halifax / Mainland / Cape Breton", bbox: [43.4, -66.4, 47.1, -59.7] },

  // PE
  { region: "pe", label: "Prince Edward Island", bbox: [45.9, -64.5, 47.1, -61.9] },

  // NL
  { region: "nl", label: "Avalon / Central / West", bbox: [46.5, -59.5, 51.8, -52.5] },

  // YT
  { region: "yt", label: "Whitehorse / Alaska Hwy", bbox: [60.0, -139.5, 64.5, -130.0] },

  // NT
  { region: "nt", label: "Yellowknife / Hay River", bbox: [59.9, -124.0, 63.5, -112.0] },

  // NU
  { region: "nu", label: "Iqaluit / Kivalliq Hubs", bbox: [59.0, -96.5, 69.0, -65.0] },
];

const OVERPASS_ENDPOINTS = [
  "https://overpass-api.de/api/interpreter",
  "https://overpass.kumi.systems/api/interpreter",
  "https://overpass.private.coffee/api/interpreter",
];

function formatAddress(tags: Record<string, string>): string {
  const street = [tags["addr:housenumber"], tags["addr:street"]]
    .filter(Boolean)
    .join(" ");
  return [street, tags["addr:city"], tags["addr:province"] || ""]
    .filter(Boolean)
    .join(", ");
}

async function fetchBoxWithRetry(spec: BBoxSpec) {
  const [s, w, n, e] = spec.bbox;
  const query = `
[out:json][timeout:45];
(
  node["amenity"="fuel"](${s},${w},${n},${e});
  way["amenity"="fuel"](${s},${w},${n},${e});
);
out center;
`.trim();

  for (let round = 0; round < 2; round++) {
    for (const endpoint of OVERPASS_ENDPOINTS) {
      try {
        const res = await fetch(endpoint, {
          method: "POST",
          headers: {
            "Content-Type": "application/x-www-form-urlencoded;charset=UTF-8",
            "User-Agent": "CanadaGasPriceSeedExporter/1.1",
          },
          body: `data=${encodeURIComponent(query)}`,
          signal: AbortSignal.timeout(30000),
        });
        if (!res.ok) continue;
        const raw = await res.json();
        return Array.isArray(raw?.elements) ? raw.elements : [];
      } catch {
        // try next mirror
      }
    }
    await new Promise((r) => setTimeout(r, 1500 * (round + 1)));
  }

  console.warn(`[WARN] Skip ${spec.region.toUpperCase()} (${spec.label}) after retries`);
  return [];
}

function parseArgs() {
  const args = process.argv.slice(2);
  let only: Set<string> | null = null;
  let skipExisting = false;

  for (let i = 0; i < args.length; i++) {
    if (args[i] === "--only" && args[i + 1]) {
      only = new Set(
        args[i + 1]
          .split(",")
          .map((x) => x.trim().toLowerCase())
          .filter(Boolean)
      );
      i++;
    } else if (args[i] === "--skip-existing") {
      skipExisting = true;
    }
  }
  return { only, skipExisting };
}

async function main() {
  const { only, skipExisting } = parseArgs();
  const outDir = path.join(process.cwd(), "public", "data");
  await fs.mkdir(outDir, { recursive: true });

  const grouped = new Map<RegionCodeLower, Map<string, any>>();
  for (const spec of REGION_BOXES) {
    if (only && !only.has(spec.region)) continue;
    if (!grouped.has(spec.region)) grouped.set(spec.region, new Map());
  }

  for (const spec of REGION_BOXES) {
    if (only && !only.has(spec.region)) continue;

    const outPath = path.join(outDir, `stations-seed-${spec.region}.json`);
    if (skipExisting) {
      try {
        await fs.access(outPath);
        continue;
      } catch {
        // file does not exist yet
      }
    }

    const elements = await fetchBoxWithRetry(spec);
    const bucket = grouped.get(spec.region)!;

    for (const el of elements) {
      const lat = Number(el?.lat ?? el?.center?.lat);
      const lng = Number(el?.lon ?? el?.center?.lon);
      if (!Number.isFinite(lat) || !Number.isFinite(lng)) continue;

      const tags = el?.tags ?? {};
      const brand =
        tags.brand ||
        tags["brand:en"] ||
        tags["brand:fr"] ||
        tags.operator ||
        tags.name ||
        "Fuel Station";

      const id = `osm-${el.type}-${el.id}`;
      bucket.set(id, {
        id,
        brand,
        name: tags.name || brand,
        address: formatAddress(tags),
        lat: Number(lat.toFixed(6)),
        lng: Number(lng.toFixed(6)),
        region: spec.region.toUpperCase(),
        source: `osm-seed-${spec.region}`,
      });
    }

    console.log(
      `[${spec.region.toUpperCase()}] ${spec.label}: +${elements.length} raw (dedup=${bucket.size})`
    );
    await new Promise((r) => setTimeout(r, 1200));
  }

  for (const [region, map] of grouped.entries()) {
    const outPath = path.join(outDir, `stations-seed-${region}.json`);
    if (skipExisting) {
      try {
        await fs.access(outPath);
        continue;
      } catch {
        // write new file
      }
    }
    const list = Array.from(map.values());
    await fs.writeFile(outPath, JSON.stringify(list, null, 2), "utf8");
    console.log(`Wrote ${list.length} -> ${outPath}`);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});