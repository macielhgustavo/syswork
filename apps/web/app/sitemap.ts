import { origin } from "./site/meta";
export default function sitemap() {
  return origin
    ? ["/site", "/site/contato"].map((path) => ({ url: origin + path }))
    : [];
}
