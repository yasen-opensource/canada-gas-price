export type MapProvider =
  | "google"
  | "apple"
  | "waze"
  | "petal"
  | "amap"
  | "baidu"
  | "tencent"
  | "osm";

export type PlatformInfo = {
  isMobile: boolean;
  isIOS: boolean;
  isAndroid: boolean;
  isHarmonyOS: boolean;
  recommendedProvider: MapProvider;
};

export function detectMapPlatform(uaInput?: string): PlatformInfo {
  const ua =
    uaInput ??
    (typeof navigator !== "undefined" ? navigator.userAgent : "");

  const isIOS = /iPhone|iPad|iPod/i.test(ua);
  const isHarmonyOS = /HarmonyOS|OpenHarmony|ArkWeb/i.test(ua);
  const isAndroid = /Android/i.test(ua) && !isHarmonyOS;
  const isMobile =
    isIOS ||
    isAndroid ||
    isHarmonyOS ||
    /Mobile|BlackBerry|IEMobile|Opera Mini/i.test(ua);

  let recommendedProvider: MapProvider = "google";
  if (isMobile && !isAndroid) {
    // iOS -> Apple Maps; HarmonyOS / non-GMS mobile -> Waze universal link (falls back to web)
    recommendedProvider = isIOS ? "apple" : "waze";
  }

  return {
    isMobile,
    isIOS,
    isAndroid,
    isHarmonyOS,
    recommendedProvider,
  };
}

export function isValidMapProvider(value: unknown): value is MapProvider {
  return (
    value === "google" ||
    value === "apple" ||
    value === "waze" ||
    value === "petal" ||
    value === "amap" ||
    value === "baidu" ||
    value === "tencent" ||
    value === "osm"
  );
}

export function buildDirectionsUrl(
  provider: MapProvider,
  lat: number,
  lng: number,
  label?: string
): string {
  const encodedLabel = encodeURIComponent(label || "Fuel Station");

  switch (provider) {
    case "apple":
      return `https://maps.apple.com/?daddr=${lat},${lng}&q=${encodedLabel}`;

    case "waze":
      // Universal link; opens Waze app if installed, otherwise web fallback
      return `https://ul.waze.com/ul?ll=${lat}%2C${lng}&navigate=yes&zoom=17`;

    case "petal":
      // Huawei Petal Maps route intent (WGS-84)
      return `petalmaps://route?daddr=${lat},${lng}(${encodedLabel})&type=drive`;

    case "amap":
      // 高德地图 (Amap)
      return `amapuri://route/plan/?dlat=${lat}&dlon=${lng}&dname=${encodedLabel}&dev=0&t=0`;

    case "baidu":
      // 百度地图 (coord_type=wgs84 for GPS coordinates outside China)
      return `baidumap://map/direction?destination=name:${encodedLabel}|latlng:${lat},${lng}&coord_type=wgs84&mode=driving`;

    case "tencent":
      // 腾讯地图
      return `qqmap://map/routeplan?type=drive&to=${encodedLabel}&tocoord=${lat},${lng}&coord_type=1`;

    case "osm":
      return `https://www.openstreetmap.org/?mlat=${lat}&mlon=${lng}#map=16/${lat}/${lng}`;

    case "google":
    default:
      return `https://www.google.com/maps/dir/?api=1&destination=${lat},${lng}`;
  }
}