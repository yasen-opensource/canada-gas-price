// src/lib/gas-open-data.ts
export type RegionCode = "QC" | "ON" | "BC" | "AB";

export type DailyPricePoint = {
  date: string; // YYYY-MM-DD
  regular: number;
  midgrade: number;
  premium: number;
  diesel: number;
};

const ONTARIO_CSV_URL =
  "https://ontario.ca/v1/files/fuel-prices/canadianpumppricesall.csv";

// 魁北克能源局公开油价页（每日更新蒙特利尔基准）
const REGIE_QC_URL =
  "https://www.regie-energie.qc.ca/fr/consommateurs/prix-carburants";

function normalizeDate(raw: string): string | null {
  const s = raw.replace(/"/g, "").trim();
  // 匹配 YYYY-MM-DD 或 YYYY/MM/DD
  const iso = s.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})/);
  if (iso) {
    return `${iso[1]}-${iso[2].padStart(2, "0")}-${iso[3].padStart(2, "0")}`;
  }
  // 匹配 MM/DD/YYYY
  const us = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/);
  if (us) {
    return `${us[3]}-${us[1].padStart(2, "0")}-${us[2].padStart(2, "0")}`;
  }
  return null;
}

function parseCsvLine(line: string): string[] {
  const result: string[] = [];
  let current = "";
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === "," && !inQuotes) {
      result.push(current.trim());
      current = "";
    } else {
      current += ch;
    }
  }
  result.push(current.trim());
  return result;
}

/**
 * 抓取魁北克能源局（Régie de l'énergie）最新蒙特利尔官方零售参考价（工作日更新）
 */
async function fetchLatestQuebecRegiePrice(): Promise<DailyPricePoint | null> {
  try {
    const res = await fetch(REGIE_QC_URL, {
      headers: {
        "User-Agent":
          "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
        Accept: "text/html,application/xhtml+xml",
        "Accept-Language": "fr-CA,fr;q=0.9,en;q=0.8",
      },
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) {
      console.warn("[RegieQC] HTTP status:", res.status);
      return null;
    }
    const html = await res.text();
    const isoDateMatch = html.match(/(202\d-\d{2}-\d{2})/);
    const priceMatches = Array.from(html.matchAll(/\b(1[3-8]\d[.,]\d)\b/g))
      .map((m) => Number(m[1].replace(",", ".")))
      .filter((n) => Number.isFinite(n) && n >= 130 && n <= 190);

    console.warn("[RegieQC] matched date:", isoDateMatch?.[1], "prices count:", priceMatches.length);
    if (priceMatches.length === 0) return null;

    const regular = Number(Math.max(...priceMatches).toFixed(1));
    const date = isoDateMatch ? isoDateMatch[1] : new Date().toISOString().slice(0, 10);

    return {
      date,
      regular,
      midgrade: Number((regular + 9).toFixed(1)),
      premium: Number((regular + 18).toFixed(1)),
      diesel: Number((regular + 12).toFixed(1)),
    };
  } catch (err) {
    console.warn("[RegieQC] fetch error:", err);
    return null;
  }
}

/**
 * 解析 Ontario / NRCan 官方历史 CSV 序列
 */
export async function fetchOfficialSeriesByRegion(
  region: RegionCode,
  days = 90
): Promise<DailyPricePoint[]> {
  const mapByDate = new Map<string, DailyPricePoint>();

  try {
    const res = await fetch(ONTARIO_CSV_URL, {
      headers: { "User-Agent": "CanadaGasPriceApp/1.0 (https://xiaoqi.com)" },
      signal: AbortSignal.timeout(10000),
    });

    if (res.ok) {
      const text = await res.text();
      const lines = text.split(/\r?\n/).filter(Boolean);
      if (lines.length >= 2) {
        const headers = parseCsvLine(lines[0]).map((h) =>
          h.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase()
        );
        const dateIdx = Math.max(
          0,
          headers.findIndex((h) => h.includes("date") || h.includes("survey"))
        );

        const cityKeywords: Record<RegionCode, string[]> = {
          QC: ["montreal", "quebec"],
          ON: ["toronto", "ottawa"],
          BC: ["vancouver"],
          AB: ["calgary", "edmonton"],
        };

        const cityIdx = headers.findIndex((h) =>
          cityKeywords[region].some((kw) => h.includes(kw))
        );

        const cutoff = new Date();
        cutoff.setDate(cutoff.getDate() - days);

        for (let i = 1; i < lines.length; i++) {
          const cols = parseCsvLine(lines[i]);
          const date = normalizeDate(cols[dateIdx] || "");
          if (!date || new Date(date) < cutoff) continue;

          const rawVal = cityIdx >= 0 ? Number(cols[cityIdx]) : NaN;
          if (!Number.isFinite(rawVal) || rawVal <= 0) continue;

          const regular = Number((rawVal < 10 ? rawVal * 100 : rawVal).toFixed(1));
          mapByDate.set(date, {
            date,
            regular,
            midgrade: Number((regular + 9).toFixed(1)),
            premium: Number((regular + 18).toFixed(1)),
            diesel: Number((regular + 12).toFixed(1)),
          });
        }
      }
    }
  } catch (err) {
    console.warn("[OpenData] CSV fetch failed:", err);
  }

  // 若查询 QC，同时叠加魁省能源局最新工作日油价，把最新日期推进到本周/当日
  if (region === "QC") {
    const latestQc = await fetchLatestQuebecRegiePrice();
    if (latestQc) {
      mapByDate.set(latestQc.date, latestQc);
    }
  }

  return Array.from(mapByDate.values()).sort((a, b) => a.date.localeCompare(b.date));
}

export function getFallbackPriceByRegion(region: RegionCode): DailyPricePoint {
  const date = new Date().toISOString().slice(0, 10);
  switch (region) {
    case "BC":
      return { date, regular: 168.9, midgrade: 177.9, premium: 186.9, diesel: 176.9 };
    case "AB":
      return { date, regular: 138.9, midgrade: 147.9, premium: 156.9, diesel: 152.9 };
    case "ON":
      return { date, regular: 156.6, midgrade: 165.6, premium: 174.6, diesel: 168.6 };
    case "QC":
    default:
      return { date, regular: 153.9, midgrade: 162.9, premium: 171.9, diesel: 165.9 };
  }
}