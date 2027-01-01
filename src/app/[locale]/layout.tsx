import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { NextIntlClientProvider } from "next-intl";
import { getMessages, getTranslations, setRequestLocale } from "next-intl/server";
import LanguageSwitcher from "@/components/LanguageSwitcher";
import Providers from "@/components/Providers";
import { RTL_LOCALES, routing } from "@/i18n/routing";
import { ReactNode } from "react";

type SupportedLocale = (typeof routing.locales)[number];

function isSupportedLocale(locale: string): locale is SupportedLocale {
  return (routing.locales as readonly string[]).includes(locale);
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>;
}): Promise<Metadata> {
  const { locale } = await params;
  const resolvedLocale = isSupportedLocale(locale) ? locale : routing.defaultLocale;
  const t = await getTranslations({ locale: resolvedLocale, namespace: "Home" });

  return {
    title: t("title"),
  };
}

export default async function LocaleLayout({
  children,
  params,
}: {
  children: ReactNode;
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  if (!isSupportedLocale(locale)) {
    notFound();
  }

  setRequestLocale(locale);

  const messages = await getMessages();
  const t = await getTranslations({ locale, namespace: "Home" });
  const dir = RTL_LOCALES.has(locale) ? "rtl" : "ltr";

  return (
    <NextIntlClientProvider messages={messages}>
      <Providers>
        <div
          dir={dir}
          lang={locale}
          data-locale={locale}
          className="min-h-screen bg-gray-50 text-gray-900"
        >
          <header className="bg-white border-b px-4 py-3 flex justify-between items-center gap-3">
            <h1 className="text-xl font-bold truncate">{t("title")}</h1>
            <LanguageSwitcher currentLocale={locale} />
          </header>
          <main className="p-4 max-w-6xl mx-auto">{children}</main>
        </div>
      </Providers>
    </NextIntlClientProvider>
  );
}