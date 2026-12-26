import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Canada Gas Price",
  description: "Real-time Canadian gas station prices",
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html suppressHydrationWarning>
      <body>{children}</body>
    </html>
  );
}