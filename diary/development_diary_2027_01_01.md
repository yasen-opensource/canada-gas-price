# Development Diary — Canada Gas Price (`canada-gas-price`)

**Document Type:** Engineering Reference, Architecture Decision Record (ADR), Incident Postmortem & Training Material  
**Session Date:** Friday, January 1, 2027  
**Baseline Release:** `v1.0.0` (December 31, 2026)  
**Target Environment:** Next.js App Router on Azure Web App (`canada-gas-price.xiaoqi.com`), Desktop Chrome/Edge DevTools, Mobile WebView (Huawei Mate 70)  
**Primary Modules Covered:** `src/app/api/map-worker/route.ts`, `src/lib/maplibre-style.ts`, `src/components/StationMap.tsx` (tracked in session as `StationMap_3.tsx`)

---

## 1. Requirements Analysis & Operational Context

### 1.1 Product & User Requirements
1. **National-to-Local Map Continuity:** Support smooth transitions from a Canada-wide overview (zoom $\le 4.8$, highlighting regional reference hubs and `REF` markers) down to hyper-local city/neighborhood views (e.g., Pointe-Claire / Dollard-des-Ormeaux / Kirkland) with brand-aware pie-chart clusters and individual station popups.
2. **Resilient Data Ingestion:** Keep the station list and lookup flow usable even when live tile/worker or upstream map assets encounter transient failures.
3. **Zero-Friction First Paint:** Render the map canvas on initial load without forcing end users to manually click a recovery button under normal routing conditions.
4. **Cross-Device Legibility:** Guarantee that cluster counts, brand badges, and hub markers remain crisp and legible on both desktop browsers and constrained mobile WebViews (specifically verified on Huawei Mate 70).
5. **Noise-Free Observability:** Eliminate application-owned console errors and upstream MapLibre style/sprite warnings so real regressions stand out during triage.

### 1.2 Platform & Hosting Constraints (Azure Web App)
* **Strict Module MIME Enforcement:** Browsers reject module workers if the server or gateway responds with `text/html` (such as SPA/i18n fallback pages or misrouted `.mjs` static assets).
* **Immutable / Non-Extensible ESM Namespaces:** Bundled ESM namespace imports (`import * as maplibregl from "maplibre-gl"`) can throw `TypeError: Cannot add property workerUrl, object is not extensible` if mutated directly.
* **Standalone / Packaging Boundaries:** Server routes must tolerate differences between local `node_modules` availability and deployed build artifacts.
* **Upstream Style Volatility:** Third-party vector styles (e.g., OpenFreeMap bright style) can ship shield filter expressions containing `null` operands or POI sprite IDs absent from the active sprite sheet.
* **Extension Pollution:** User environments frequently inject content scripts (e.g., `Chat Integration`), producing non-app promise rejections that must be separated from application defects during QA.

### 1.3 Non-Functional Requirements
* **Bounded Lifecycle Safety:** Avoid automatic `setTimeout` + `mapInstanceKey` remount loops inside error handlers; guard async initialization with mount/cancellation checks.
* **Graceful Degradation:** Preserve actionable UI feedback (`workerNotice` + **Retry Map**) when gateway/worker faults persist.
* **Maintainability for Onboarding:** Keep exports, helper contracts, and trade-offs explicit so new engineers can diagnose regressions without guesswork.

---

## 2. Executive Summary & Change Matrix

| ID | Area | Observed Symptom | Root Cause | Working Solution Applied | Status |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **INC-01** | Worker Proxy & First Load | Blank map + banner on initial load (`text/html` MIME error); **Retry Map** recovered | `new maplibregl.Map(...)` started before worker proxy routing was registered on mount | Upfront `trySetMapLibreWorkerUrl("/api/map-worker")` + guarded retry state & manual button | Mitigated / Hardened |
| **INC-02** | Mobile Cluster Markers | On Huawei Mate 70, pie rings rendered but center count was missing/washed out | SVG `<text>` / baseline & compositing quirks inside MapLibre HTML markers on mobile WebViews | Replaced center SVG text with a DOM `<span>` overlay (`#0f172a` fill, `#ffffff` border, `z-index: 2`) | Fixed |
| **INC-03** | Style Sanitization Exports | Missing `stripMapStyleNoise` import; nested `null` filters slipped through | Shallow `[op, a, b]` check in `hasNullComparison`; missing exports in `maplibre-style.ts` | Added recursive `hasNullFilterOperand`, `isNoisyShieldLayer`, `sanitizeStyleFilterNoise`, `stripMapStyleNoise` | Fixed |
| **INC-04** | Console Noise (Shields & Sprites) | Warnings for `highway-shield-non-us`, `road_shield_us`, `swimming_pool`, `office`, `gate` | Raw URL bypassed pre-load sanitization; `styleimagemissing` ignored non-brand POI IDs | Async `loadSanitizedStyle()` pre-fetch with URL fallback + $1\times 1$ transparent `ImageData` fallback | Fixed |
| **INC-05** | Async Effect Lifecycle | Potential race conditions or stale listener removal during async style prep | Unawaited map setup lacked `isMounted` async guard & explicit handler references | Guarded async init with `isMounted` and deterministic `map.off(...)` cleanup | Fixed |

### Non-App / External Item Triaged
* **Unhandled Promise Rejection (`A listener indicated an asynchronous response by returning true, but the message channel closed before a response was received`):** Observed alongside `[Chat Integration] Content script 已加载`. Originated from an installed browser extension, not `canada-gas-price`.

---

## 3. Option Analysis: Benefits, Pros & Cons by Problem Area

### 3.1 Worker Delivery & MIME-Type Hardening (Azure Web App)

| Approach | Core Benefits | Pros | Cons | Verdict |
| :--- | :--- | :--- | :--- | :--- |
| **Option A: Static `public/maplibre-gl-worker.mjs` only** | Zero app code; direct CDN/static serving if configured | Simple mental model; fast when headers are right | Vulnerable to Azure/gateway `.mjs` rewrite/fallback to `text/html`; hard to audit per route | Rejected as sole strategy |
| **Option B: Client `fetch()` + `Blob` URL wrapper** | Avoids touching server routing configs | Can wrap scripts in isolated client environments | Breaks ESM relative/module semantics; adds async delay & unmount race conditions | Rejected |
| **Option C: Server Proxy (`/api/map-worker`) + Safe Setter** | Explicit `application/javascript; charset=utf-8` + `X-Content-Type-Options: nosniff`; works around namespace immutability | Full header control; single origin; pairs cleanly with `try/catch` `setWorkerUrl` and manual retry | Adds a Node/route hop and requires candidate path checks across build layouts | **Selected** |

### 3.2 Namespace Mutation & Retry Control

| Approach | Core Benefits | Pros | Cons | Verdict |
| :--- | :--- | :--- | :--- | :--- |
| **Option A: Direct `maplibregl.workerUrl = url`** | Minimal lines of code | Works in mutable CJS/UMD bundles | Throws `TypeError` on non-extensible ESM namespaces, aborting error handlers | Rejected |
| **Option B: Auto `setTimeout` + `setMapInstanceKey` loop** | Attempts self-healing without user clicks | Can recover from transient race states | Risks tear-down/remount storms and GPU thrashing on persistent gateway errors | Rejected |
| **Option C: `try/catch` `setWorkerUrl` + Manual Retry** | Deterministic state machine; zero crash loops | Safe across ESM/bundler targets; user retains explicit **Retry Map** control | Requires one extra click if proxy itself is down after initial failure | **Selected** |

### 3.3 Cluster Center Count Rendering (Mobile WebViews)

| Approach | Core Benefits | Pros | Cons | Verdict |
| :--- | :--- | :--- | :--- | :--- |
| **Option A: Pure SVG (`<path>` + `<text>`)** | Single vector coordinate space | Crisp scaling in desktop SVG engines | Mobile WebView/HarmonyOS compositing can drop or clip `<text>` glyphs | Rejected |
| **Option B: Pure Canvas/Sprite markers** | Offloads drawing from DOM | Predictable GPU texture path | Harder dynamic typography & accessibility semantics for multi-slice pies | Deferred |
| **Option C: Hybrid SVG Pie + DOM Center `<span>`** | Combines vector slices with rock-solid text layout | Immune to SVG text-baseline bugs; high contrast; easy `Xk` / `REF` formatting | Two composited layers per cluster marker (mitigated by `pointer-events: none`) | **Selected** |

### 3.4 Style Filter & Sprite Noise Remediation

| Approach | Core Benefits | Pros | Cons | Verdict |
| :--- | :--- | :--- | :--- | :--- |
| **Option A: Ignore console warnings** | Zero engineering effort | No runtime fetch overhead | Masks real regressions; noisy logs for QA and on-call engineers | Rejected |
| **Option B: Runtime-only `map.removeLayer()`** | No pre-fetch required | Works even if style JSON fetch fails | Worker still logs initial parse/filter warnings before removal | Partial only |
| **Option C: Pre-load Sanitization + Runtime Strip + Sprite Fallback** | Defense-in-depth across parse and render phases | Eliminates shield filter & missing POI sprite warnings; falls back to URL if fetch fails | Slight async startup cost and extra `ImageData` allocations for unused POI IDs | **Selected** |

---

## 4. Detailed Investigation & Bug Findings

1. **INC-01 (First-Load Worker Blocking):** Constructing `maplibregl.Map` before registering `/api/map-worker` let the initial worker request hit the gateway `text/html` response. Manual retry worked by resetting `workerRetryAttemptedRef`, re-applying the worker URL, and incrementing `mapInstanceKey`.
2. **INC-02 (Huawei Mate 70 Center Count):** Pie wedges rendered, but SVG `<text>` inside the center circle failed to display reliably on mobile WebView. Moving the center readout to a Flexbox-centered DOM `<span>` restored legibility.
3. **INC-03 & INC-04 (Style & Sprite Noise):** Shallow filter checks missed nested `null` operands in `highway-shield-non-us` / `road_shield_us`, and `styleimagemissing` lacked a transparent fallback for `swimming_pool`, `office`, and `gate`.
4. **INC-05 (Async Effect Teardown):** Awaiting `loadSanitizedStyle()` inside `useEffect` requires an `isMounted` check before creating the map and explicit listener references so cleanup always detaches event handlers and removes the map instance.

---

## 5. Code Changes — Before & After

### 5.1 `src/lib/maplibre-style.ts`

#### Before (`v1.0.0` baseline)
```ts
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
```

#### After (Working Solution)
```ts
const SHIELD_NOISE_PATTERNS = [
  "shield",
  "highway-shield",
  "highway_shield",
  "road_shield",
  "road-shield",
];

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
```

### 5.2 `src/components/StationMap.tsx` (`StationMap_3.tsx`)

#### Before: SVG Center Count, Raw Style Init, Brand-Only Sprite Fallback
```tsx
const map = new maplibregl.Map({ container, style: resolveMapStyle(), center, zoom });
// SVG <text> center label inside cluster marker
// styleimagemissing only handled brand-badge-* and brand-dyn-*
```

#### After: Working Solution
```tsx
// 1. Upfront worker proxy registration (safe against non-extensible namespaces)
trySetMapLibreWorkerUrl(WORKER_PROXY_URL);

// 2. Async pre-sanitized style load with URL fallback + isMounted guard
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
  // Attach controls, runtime stripPoliticalLayers / stripMapStyleNoise, and cleanup
})();

// 3. Transparent 1x1 ImageData fallback for non-brand POI sprites
const handleStyleImageMissing = (e: { id: string }) => {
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
```

```tsx
// 4. DOM center badge for mobile WebView legibility
const centerSize = Math.round(size * 0.48);
const centerBadge = document.createElement("span");
centerBadge.textContent = total >= 1000 ? `${Math.round(total / 1000)}k` : String(total);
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
  pointerEvents: "none",
  zIndex: "2",
});
wrapper.appendChild(centerBadge);
```

---

## 6. Training Playbook & Post-Deploy Verification Checklist

1. **Reproduce Across Form Factors:** Verify both desktop DevTools (Console + Network) and a physical mobile WebView before closing UI tickets.
2. **Isolate Extension Noise:** Always re-test in an Incognito/Private window with extensions disabled.
3. **Defense-in-Depth Styling:** Combine pre-load JSON sanitization, runtime layer stripping on `style.load` / `styledata`, and a transparent `styleimagemissing` fallback.
4. **Verification Steps:**
   * Run `npm run build` and TypeScript checks with zero errors.
   * Confirm `/en` loads without the blocking worker banner on first visit.
   * Zoom out to verify national `REF` hubs and zoom in to verify local pie clusters.
   * Verify Huawei Mate 70 cluster counts are crisp and centered.
   * Confirm Incognito Console has zero app errors.