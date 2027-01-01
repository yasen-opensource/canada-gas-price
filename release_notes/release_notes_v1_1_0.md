# Release Notes — Canada Gas Price `v1.1.0`

**Release Date:** Friday, January 1, 2027  
**Previous Release:** `v1.0.0` (December 31, 2026)  
**Target Environment:** Azure Web App (`canada-gas-price.xiaoqi.com`), Desktop Browsers, Mobile WebViews (Huawei Mate 70)

## Highlights

`v1.1.0` is a stability, cross-device rendering, and observability release focused on `MapLibre GL` initialization on Azure Web App, cluster badge legibility on mobile WebViews, and console noise reduction.

- **Worker Proxy & Safe Namespace Handling:** Registers `/api/map-worker` upfront using a non-throwing `trySetMapLibreWorkerUrl` guard while preserving manual **Retry Map** recovery and preventing automatic remount loops.
- **Mobile Cluster Count Legibility:** Replaces SVG `<text>` center counts with a DOM `<span>` overlay so cluster totals and `REF` hub badges remain crisp on mobile WebViews (verified on Huawei Mate 70).
- **Style & Sprite Sanitization:** Pre-fetches and sanitizes style specifications via `loadSanitizedStyle()` (with safe URL fallback), strips nested `null` shield filters at runtime, and registers a $1 \times 1$ transparent `ImageData` fallback for missing POI sprites.
- **Async Lifecycle Hardening:** Guards async style preparation with mount checks and explicit listener cleanup during teardown and retries.

## What's Changed

### Bug Fixes

- **Map Worker Initialization & Recovery (`StationMap.tsx`):** Eliminated `TypeError: Cannot add property workerUrl, object is not extensible` on immutable ESM namespaces, removed the `setTimeout` + `mapInstanceKey` rebuild loop from error handling, and kept explicit **Retry Map** support when `/api/map-worker` encounters gateway errors.
- **Mobile Cluster Center Badge (`StationMap.tsx`):** Moved cluster center counts (`total`, `Xk`, and `REF`) out of SVG `<text>` into a centered, high-contrast DOM `<span>` (`#0f172a` fill, `#ffffff` border, `pointer-events: none`, `z-index: 2`).
- **Missing POI Sprite Warnings (`StationMap.tsx`):** Extended `handleStyleImageMissing` beyond `brand-badge-*` and `brand-dyn-*` to register a transparent fallback for map POI sprites such as `swimming_pool`, `office`, and `gate`.
- **Upstream Style Filter Noise (`maplibre-style.ts`):** Replaced shallow filter checks with recursive `hasNullFilterOperand`, added `isNoisyShieldLayer`, and exported `sanitizeStyleFilterNoise` and `stripMapStyleNoise` with `try/catch` guards during `style.load` and `styledata` transitions.
- **Async Effect Teardown (`StationMap.tsx`):** Added an `isMounted` guard around async style pre-loading and tracked listener references for deterministic cleanup.

### Infrastructure & Deployment Notes

- **Worker Endpoint (`/api/map-worker`):** Continues serving worker scripts with `Content-Type: application/javascript; charset=utf-8` and `X-Content-Type-Options: nosniff` across candidate paths (`public/maplibre-gl-worker.mjs` and `node_modules/maplibre-gl/dist/...`).
- **External Extension Noise:** Unhandled `message channel closed` promise rejections caused by third-party browser content scripts (such as `Chat Integration`) are outside application scope; validate app errors in an Incognito window with extensions disabled.

## Upgrade & Verification Checklist

1. Run `npm run build` and TypeScript verification with zero errors.
2. Confirm `GET /api/map-worker` returns HTTP `200` with `application/javascript; charset=utf-8`.
3. Verify `/en` renders on first load without the blocking worker banner, supports zoom-out to national `REF` hubs, and renders local pie clusters.
4. Verify cluster center numbers on mobile viewports (including Huawei Mate 70) and confirm zero app errors in an Incognito DevTools console.