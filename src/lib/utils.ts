import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

export function formatPrice(cents?: number) {
  if (cents == null) return "—";
  return `${cents.toFixed(1)}¢`;
}

export function openNavigation(lat: number, lng: number, label?: string) {
  const dest = `${lat},${lng}`;
  const isIOS = /iPad|iPhone|iPod/.test(navigator.userAgent);
  const isAndroid = /Android/.test(navigator.userAgent);

  if (isIOS) {
    window.open(`maps://maps.apple.com/?daddr=${dest}&dirflg=d`);
  } else if (isAndroid) {
    window.open(`geo:${dest}?q=${dest}(${encodeURIComponent(label || "Gas Station")})`);
  } else {
    window.open(`https://www.google.com/maps/dir/?api=1&destination=${dest}`);
  }
}