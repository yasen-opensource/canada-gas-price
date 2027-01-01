import { defineRouting } from "next-intl/routing";
import { createNavigation } from "next-intl/navigation";

export const routing = defineRouting({
  locales: ["en", "zh", "fr", "es", "pt", "ru", "ar", "hi"],
  defaultLocale: "en",
});

export type AppLocale = (typeof routing.locales)[number];

export const RTL_LOCALES = new Set<string>(["ar"]);

export const { Link, redirect, usePathname, useRouter } =
  createNavigation(routing);