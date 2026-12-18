// Gera assets Android a partir da mesma marca usada no web.
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
let sharp;
try {
  sharp = (await import("sharp")).default;
} catch {
  console.error(
    "sharp não encontrado. Rode `npm install` na raiz do monorepo e tente de novo.",
  );
  process.exit(1);
}

const src = path.resolve(root, "../web/public/syswork.webp");
const { width } = await sharp(src).metadata();
const mark = await sharp(src)
  .extract({
    left: Math.round(width * 0.35),
    top: Math.round(width * 0.3),
    width: Math.round(width * 0.3),
    height: Math.round(width * 0.4),
  })
  .png()
  .toBuffer();
await mkdir(path.join(root, "assets"), { recursive: true });
for (const name of ["icon", "adaptive-icon", "splash"]) {
  const image = await sharp(mark)
    .resize({ height: name === "icon" ? 750 : 595 })
    .png()
    .toBuffer();
  const png = await sharp({
    create: {
      width: 1024,
      height: 1024,
      channels: 4,
      background: "#0B1C31",
    },
  })
    // Mesma composição da marca usada em finish.css no web.
    .composite([{ input: image, gravity: "centre", blend: "screen" }])
    .png()
    .toBuffer();
  await writeFile(path.join(root, "assets", name + ".png"), png);
}
