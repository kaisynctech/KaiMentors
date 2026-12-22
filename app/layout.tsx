import type { Metadata } from "next";
import { Inter } from "next/font/google";
import { headers } from "next/headers";
import { AcademyThemeStyle } from "@/components/academy-theme-style";
import { themedTraderForHost } from "@/lib/academy-theme-server";
import "./globals.css";

const inter = Inter({ subsets: ["latin"], variable: "--font-inter" });

export const metadata: Metadata = {
  title: {
    default: "KaiMentors",
    template: "%s | KaiMentors",
  },
  description:
    "Verified-access portals for forex mentors, trading educators, and academies.",
};

export default async function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  // An academy's own domain wears that academy's look everywhere (website, sign-in, portal, dashboard).
  const requestHeaders = await headers();
  const themedTrader = await themedTraderForHost(
    requestHeaders.get("x-forwarded-host") ?? requestHeaders.get("host"),
  );
  return (
    <html lang="en">
      <head>
        <AcademyThemeStyle traderId={themedTrader} />
      </head>
      <body className={inter.variable}>{children}</body>
    </html>
  );
}
