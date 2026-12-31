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

export type DirectionsTarget = {
  primaryUrl: string;
  /** 可选 Android/华为 Intent 唤起地址（仅手动或二次尝试，不自动弹官网） */
  intentUrl?: string;
  /** 仅供用户主动点击的官网/网页兜底链接 */
  webFallbackUrl?: string;
  isCustomScheme: boolean;
  label: string;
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

export function buildDirectionsTarget(
  provider: MapProvider,
  lat: number,
  lng: number,
  stationName?: string
): DirectionsTarget {
  const name = encodeURIComponent(stationName || "Fuel Station");

  switch (provider) {
    case "apple":
      return {
        primaryUrl: `https://maps.apple.com/?daddr=${lat},${lng}&q=${name}`,
        isCustomScheme: false,
        label: "Apple Maps",
      };

    case "waze":
      return {
        primaryUrl: `https://ul.waze.com/ul?ll=${lat}%2C${lng}&navigate=yes&zoom=17`,
        isCustomScheme: false,
        label: "Waze",
      };

    case "petal":
      return {
        primaryUrl: `petalmaps://route?daddr=${lat},${lng}(${name})&type=drive`,
        intentUrl: `intent://route?daddr=${lat},${lng}(${name})&type=drive#Intent;scheme=petalmaps;package=com.huawei.maps.app;end`,
        webFallbackUrl: "https://consumer.huawei.com/en/mobileservices/petalmaps/",
        isCustomScheme: true,
        label: "花瓣地图",
      };

    case "amap":
      return {
        primaryUrl: `amapuri://route/plan/?dlat=${lat}&dlon=${lng}&dname=${name}&dev=0&t=0`,
        intentUrl: `intent://route/plan/?dlat=${lat}&dlon=${lng}&dname=${name}&dev=0&t=0#Intent;scheme=amapuri;package=com.autonavi.minimap;end`,
        webFallbackUrl: `https://uri.amap.com/navigation?to=${lng},${lat},${name}&mode=car&policy=1&src=xiaoqi`,
        isCustomScheme: true,
        label: "高德地图",
      };

    case "baidu":
      return {
        primaryUrl: `baidumap://map/direction?destination=name:${name}|latlng:${lat},${lng}&coord_type=wgs84&mode=driving`,
        intentUrl: `intent://map/direction?destination=name:${name}|latlng:${lat},${lng}&coord_type=wgs84&mode=driving#Intent;scheme=baidumap;package=com.baidu.BaiduMap;end`,
        webFallbackUrl: `https://api.map.baidu.com/direction?destination=latlng:${lat},${lng}|name:${name}&mode=driving&coord_type=wgs84&output=html&src=xiaoqi`,
        isCustomScheme: true,
        label: "百度地图",
      };

    case "tencent":
      return {
        primaryUrl: `qqmap://map/routeplan?type=drive&to=${name}&tocoord=${lat},${lng}&coord_type=1`,
        intentUrl: `intent://map/routeplan?type=drive&to=${name}&tocoord=${lat},${lng}&coord_type=1#Intent;scheme=qqmap;package=com.tencent.map;end`,
        webFallbackUrl: `https://apis.map.qq.com/uri/v1/routeplan?type=drive&to=${name}&tocoord=${lat},${lng}&referer=xiaoqi`,
        isCustomScheme: true,
        label: "腾讯地图",
      };

    case "osm":
      return {
        primaryUrl: `https://www.openstreetmap.org/?mlat=${lat}&mlon=${lng}#map=16/${lat}/${lng}`,
        isCustomScheme: false,
        label: "OpenStreetMap",
      };

    case "google":
    default:
      return {
        primaryUrl: `https://www.google.com/maps/dir/?api=1&destination=${lat},${lng}`,
        isCustomScheme: false,
        label: "Google Maps",
      };
  }
}