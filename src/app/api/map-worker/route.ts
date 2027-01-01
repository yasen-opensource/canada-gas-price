import fs from "node:fs/promises";
import path from "node:path";
import { NextResponse } from "next/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const CANDIDATE_PATHS = [
  ["public", "maplibre-gl-worker.mjs"],
  ["node_modules", "maplibre-gl", "dist", "maplibre-gl-worker.mjs"],
  ["node_modules", "maplibre-gl", "dist", "maplibre-gl-worker-dev.mjs"],
] as const;

let cachedScript: { expiresAt: number; code: string; sourcePath: string } | null = null;
const CACHE_TTL_MS = 24 * 60 * 60 * 1000;

async function loadWorkerScript(): Promise<{ code: string; sourcePath: string } | null> {
  const now = Date.now();
  if (cachedScript && cachedScript.expiresAt > now) {
    return { code: cachedScript.code, sourcePath: cachedScript.sourcePath };
  }

  for (const segments of CANDIDATE_PATHS) {
    const fullPath = path.join(process.cwd(), ...segments);
    try {
      const code = await fs.readFile(fullPath, "utf8");
      const trimmed = code.trimStart();
      if (!code || trimmed.startsWith("<!DOCTYPE") || trimmed.startsWith("<html")) {
        continue;
      }
      cachedScript = {
        expiresAt: now + CACHE_TTL_MS,
        code,
        sourcePath: segments.join("/"),
      };
      return { code, sourcePath: cachedScript.sourcePath };
    } catch {
      // try next candidate
    }
  }

  return null;
}

export async function GET() {
  const loaded = await loadWorkerScript();

  if (!loaded) {
    return NextResponse.json(
      { error: "MapLibre worker script not found on server." },
      {
        status: 404,
        headers: {
          "Cache-Control": "no-store",
        },
      }
    );
  }

  return new NextResponse(loaded.code, {
    status: 200,
    headers: {
      "Content-Type": "application/javascript; charset=utf-8",
      "Cache-Control": "public, max-age=86400, stale-while-revalidate=604800",
      "X-Content-Type-Options": "nosniff",
      "X-Map-Worker-Source": loaded.sourcePath,
    },
  });
}