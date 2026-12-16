// Gera icon.png / adaptive-icon.png / splash.png a partir de assets/icon.svg.
// Usa o `sharp` já presente na raiz do monorepo (ou instale com `npm i -D sharp`).
// Os PNGs não vão no snapshot de push (só UTF-8); gere antes do build EAS.
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
let sharp;
try {
  sharp = (await import("sharp")).default;
} catch {
  console.error("sharp não encontrado. Rode `npm install` na raiz do monorepo e tente de novo.");
  process.exit(1);
}

const svg = (size, pad) => Buffer.from(`
<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 1024 1024">
  <rect width="1024" height="1024" fill="#0A1E33"/>
  <g transform="translate(512 512) scale(${1 - pad}) translate(-512 -512)">
    <circle cx="512" cy="512" r="300" fill="none" stroke="#0B6CB8" stroke-width="92"/>
    <circle cx="512" cy="512" r="118" fill="#FFFFFF"/>
    <circle cx="512" cy="512" r="46" fill="#0A1E33"/>
  </g>
</svg>`);

await mkdir(path.join(root, "assets"), { recursive: true });
for (const [name, size, pad] of [
  ["icon.png", 1024, 0.08],
  ["adaptive-icon.png", 1024, 0.28],
  ["splash.png", 2048, 0.45],
]) {
  const png = await sharp(svg(size, pad)).png().toBuffer();
  await writeFile(path.join(root, "assets", name), png);
  console.log("gerado", name, png.length, "bytes");
}
