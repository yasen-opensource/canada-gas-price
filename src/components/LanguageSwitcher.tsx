"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { usePathname, useRouter } from "@/i18n/routing";
import { RTL_LOCALES, routing } from "@/i18n/routing";

const LOCALE_OPTIONS: Array<{ code: string; label: string }> = [
  { code: "en", label: "English" },
  { code: "zh", label: "中文" },
  { code: "fr", label: "Français" },
  { code: "es", label: "Español" },
  { code: "pt", label: "Português" },
  { code: "ru", label: "Русский" },
  { code: "ar", label: "العربية" },
  { code: "hi", label: "हिन्दी" },
];

export default function LanguageSwitcher({
  currentLocale,
}: {
  currentLocale: string;
}) {
  const t = useTranslations("Common");
  const router = useRouter();
  const pathname = usePathname();

  const handleChange = (e: React.ChangeEvent<HTMLSelectElement>) => {
    const nextLocale = e.target.value;
    if (!routing.locales.includes(nextLocale as (typeof routing.locales)[number])) {
      return;
    }

    if (typeof document !== "undefined") {
      document.documentElement.lang = nextLocale;
      document.documentElement.dir = RTL_LOCALES.has(nextLocale) ? "rtl" : "ltr";
    }

    router.replace(pathname, { locale: nextLocale });
  };

  return (
    <label className="inline-flex items-center gap-2 text-sm shrink-0">
      <span className="text-gray-600 hidden sm:inline">{t("language")}</span>
      <select
        aria-label={t("language")}
        value={currentLocale}
        onChange={handleChange}
        className="rounded-lg border border-gray-300 bg-white px-2.5 py-1.5 text-sm font-medium text-gray-800 shadow-sm focus:border-blue-500 focus:outline-none"
      >
        {LOCALE_OPTIONS.map((opt) => (
          <option key={opt.code} value={opt.code}>
            {opt.label}
          </option>
        ))}
      </select>
    </label>
  );
}