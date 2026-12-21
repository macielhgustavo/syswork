import { origin } from "./site/meta";
export default function robots() {
  return origin
    ? {
        rules: {
          userAgent: "*",
          disallow: "/",
          allow: ["/site", "/_next/static/", "/syswork.webp"],
        },
        sitemap: origin + "/sitemap.xml",
      }
    : { rules: { userAgent: "*", disallow: "/" } };
}
