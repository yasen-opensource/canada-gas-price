"use client";

import { useLocale } from "next-intl";
import { usePathname, useRouter } from "@/i18n/routing";

export default function LanguageSwitcher() {
  const locale = useLocale();
  const router = useRouter();
  const pathname = usePathname();

  function switchLocale(next: string) {
    router.replace(pathname, { locale: next });
  }

  return (
    <div className="flex gap-1 text-sm">
      <button
        onClick={() => switchLocale("en")}
        className={locale === "en" ? "font-bold underline" : ""}
      >
        EN
      </button>
      <span>|</span>
      <button
        onClick={() => switchLocale("zh")}
        className={locale === "zh" ? "font-bold underline" : ""}
      >
        中文
      </button>
    </div>
  );
}