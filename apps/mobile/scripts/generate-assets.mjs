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
// Preserve a matriz de pontos oficial em uma única tinta de alto contraste.
const { data, info } = await sharp(mark).extractChannel("green").linear(2.8, -15).raw().toBuffer({resolveWithObject:true});
const glyph = await sharp({create:{width:info.width,height:info.height,channels:3,background:"#ffffff"}})
  .joinChannel(data,{raw:{width:info.width,height:info.height,channels:1}}).png().toBuffer();
await sharp(glyph).trim().resize({height:240}).toFile(path.join(root,"assets/mark.png"));
await sharp(path.resolve(root,"../web/public/site/cabine.webp")).resize(1080).jpeg({quality:85}).toFile(path.join(root,"assets/cabine.jpg"));
for (const name of ["icon", "adaptive-icon", "splash"]) {
  const image = await sharp(glyph)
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

    .composite([{ input: image, gravity: "centre" }])
    .png()
    .toBuffer();
  await writeFile(path.join(root, "assets", name + ".png"), png);
}
