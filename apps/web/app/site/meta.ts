import type { Metadata } from "next";
const base = process.env.SYSWORK_SITE_ORIGIN;
export const origin =
  base &&
  /^https:\/\/[a-z0-9.-]+$/i.test(base) &&
  process.env.SYSWORK_INDEX === "1" &&
  process.env.NODE_ENV === "production" &&
  (!process.env.VERCEL || process.env.VERCEL_ENV === "production")
    ? base
    : null;
export function meta(
  path: string,
  title: string,
  description: string,
): Metadata {
  return {
    title,
    description,
    robots: { index: !!origin, follow: !!origin },
    ...(origin ? { alternates: { canonical: origin + path } } : {}),
    openGraph: {
      title,
      description,
      type: "website",
      locale: "pt_BR",
      siteName: "Syswork",
      ...(origin
        ? { url: origin + path, images: [origin + "/site/estrada.webp"] }
        : {}),
    },
  };
}
