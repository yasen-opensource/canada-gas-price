import { NextIntlClientProvider } from "next-intl";
import { getMessages } from "next-intl/server";
import LanguageSwitcher from "@/components/LanguageSwitcher";
import Providers from "@/components/Providers";
import { ReactNode } from "react";

export default async function LocaleLayout({
  children,
  params,
}: {
  children: ReactNode;
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  const messages = await getMessages();

  return (
    <NextIntlClientProvider messages={messages}>
        <Providers>
            <div className="min-h-screen bg-gray-50">
                <header className="bg-white border-b px-4 py-3 flex justify-between items-center">
                <h1 className="text-xl font-bold">Canada Gas Price</h1>
                <LanguageSwitcher />
                </header>
                <main className="p-4 max-w-6xl mx-auto">{children}</main>
            </div>
        </Providers>      
    </NextIntlClientProvider>
  );
}