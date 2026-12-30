export type MapProvider = "google" | "apple" | "osm";

export type PlatformInfo = {
  isMobile: boolean;
  isIOS: boolean;
  isAndroid: boolean;
  isHarmonyOS: boolean;
  hasGoogleFrameworkLikely: boolean;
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

  // Web browsers cannot reliably verify GMS; treat non-Android mobile OSes
  // (iOS, HarmonyOS) as not having Google framework by default.
  const hasGoogleFrameworkLikely = isAndroid;

  let recommendedProvider: MapProvider = "google";
  if (isMobile && !isAndroid) {
    recommendedProvider = isIOS ? "apple" : "osm";
  }

  return {
    isMobile,
    isIOS,
    isAndroid,
    isHarmonyOS,
    hasGoogleFrameworkLikely,
    recommendedProvider,
  };
}

export function buildDirectionsUrl(
  provider: MapProvider,
  lat: number,
  lng: number,
  label?: string
): string {
  const encodedLabel = label ? encodeURIComponent(label) : "";

  switch (provider) {
    case "apple":
      return `https://maps.apple.com/?daddr=${lat},${lng}${
        encodedLabel ? `&q=${encodedLabel}` : ""
      }`;
    case "osm":
      // OpenStreetMap directions / marker view (works on iOS, HarmonyOS, desktop)
      return `https://www.openstreetmap.org/?mlat=${lat}&mlon=${lng}#map=16/${lat}/${lng}`;
    case "google":
    default:
      return `https://www.google.com/maps/dir/?api=1&destination=${lat},${lng}`;
  }
}