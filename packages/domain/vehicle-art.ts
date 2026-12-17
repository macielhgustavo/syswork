// Coordenadas ortográficas comuns aos dois renderizadores. Todas as formas são
// construídas aqui com medidas fixas, sem interpolação de conteúdo de usuários.
import { axleLayouts } from "./frota";
export const CX = 300,
  TW = 36,
  TH = 90,
  WIDTH = 600;
type Pos = { code: string; axle: number };
export function axleYs(layout: string) {
  const spec = axleLayouts[layout];
  return spec.axles.map((_, i) =>
    spec.vehicle === "carreta"
      ? 325 + i * 108
      : i === 0
        ? 102
        : (spec.vehicle === "truck" ? 424 : 330) + (i - 1) * 108,
  );
}
export function arrange(layout: string, positions: Pos[]) {
  const ys = axleYs(layout),
    last = ys.at(-1)!,
    spareTop = last + 90,
    spares = positions.filter((p) => !p.axle);
  const spots = new Map<string, { x: number; y: number }>();
  for (const p of positions) {
    const dx = p.axle
      ? (
          { E: -126, D: 126, EE: -139, EI: -95, DI: 95, DE: 139 } as Record<
            string,
            number
          >
        )[p.code.slice(1)]
      : (spares.indexOf(p) - (spares.length - 1) / 2) * 55;
    spots.set(p.code, {
      x: CX + dx - TW / 2,
      y: p.axle ? ys[p.axle - 1] - TH / 2 : spareTop,
    });
  }
  return {
    spots,
    ys,
    last,
    spareTop,
    height: spares.length ? spareTop + TH + 16 : last + 90,
  };
}
const repeat = (n: number, fn: (i: number) => string) =>
  Array.from({ length: n }, (_, i) => fn(i)).join("");
const steel = "url(#steel)",
  edge = "#172b42",
  rubber = "#101d2d",
  alloy = "#aec2d4",
  white = "#f3f9ff";
const box = (
  x: number,
  y: number,
  w: number,
  h: number,
  r = 0,
  fill = steel,
  stroke = edge,
) =>
  `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${r}" fill="${fill}" stroke="${stroke}"/>`;
const dot = (x: number, y: number, r: number, f = steel) =>
  `<circle cx="${x}" cy="${y}" r="${r}" fill="${f}" stroke="${edge}"/>`;
const path = (d: string, fill = "none", stroke = edge, w = 1) =>
  `<path d="${d}" fill="${fill}" stroke="${stroke}" stroke-width="${w}" stroke-linejoin="round"/>`;
const mirror = (s: string) => s + '<g transform="scale(-1 1)">' + s + "</g>";
const gradient = (id: string, colors: string[], vertical = false) =>
  `<linearGradient id="${id}" x1="0%" y1="0%" x2="${vertical ? 0 : 100}%" y2="${vertical ? 100 : 0}%">${repeat(colors.length, (i) => `<stop offset="${(i * 100) / (colors.length - 1)}%" stop-color="${colors[i]}"/>`)}</linearGradient>`;
export const paints =
  gradient("steel", ["#435870", "#94aabc", "#e1eaf2", "#8299b1", "#425974"]) +
  gradient("panel", [
    "#526e8d",
    "#bfdaee",
    "#f6fbff",
    "#d5e4f1",
    "#93abc3",
    "#435c76",
  ]) +
  gradient(
    "glass",
    ["#071420", "#244665", "#5386ae", "#152d48", "#041322"],
    true,
  ) +
  gradient(
    "paint",
    ["#5b84ac", "#c8e2f5", "#fcffff", "#d1e4f6", "#a7c5df", "#6791b2"],
    true,
  ) +
  gradient("tread", [
    "#040d18",
    "#34475a",
    "#1c2939",
    "#25374a",
    "#131f30",
    "#050c15",
  ]) +
  gradient("blue", ["#0c4288", "#2285dc", "#66c5ff", "#1165b9", "#133571"]);
function cabin() {
  return (
    path(
      "M-104 173L-107 53Q-105 23 -88 20Q0 7 88 20Q105 23 107 53L104 173L90 187H-90Z",
      "url(#panel)",
      edge,
      2,
    ) +
    path(
      "M-97 50L-88 27Q0 15 88 27L97 50 87 78Q0 67 -87 78Z",
      "url(#glass)",
      edge,
      2,
    ) +
    path("M-89 36Q0 25 89 36M-89 40Q0 29 89 40", "none", "#90c4e5") +
    mirror(
      path(
        "M-5 66L-53 46M-72 49L-27 45M-99 58L-123 47 -128 39",
        "none",
        rubber,
        3,
      ) +
        box(-143, 27, 23, 14, 5, "url(#panel)") +
        box(-141, 31, 17, 8, 3, edge) +
        path("M-102 64L-88 85 -88 143 -102 153Z", "url(#glass)") +
        box(-98, 157, 7, 14, 2, "#547392") +
        path("M-99 54L-94 31 -77 25 -82 33Z", white) +
        box(-92, 23, 16, 4, 2, "#ffaf30"),
    ) +
    path(
      "M-85 83Q0 68 85 83L91 159 78 182H-78L-91 159Z",
      "url(#paint)",
      "#54799b",
      2,
    ) +
    path("M-76 96Q0 80 76 96L78 159Q0 172 -78 159Z", "url(#panel)", "#8da8c0") +
    mirror(
      repeat(3, (i) => box(-72 + i * 7, 102, 3, 50, 1, "#eaf8ff", "#86a7c5")),
    ) +
    box(-40, 97, 80, 39, 8, "url(#paint)", "#6888a5") +
    box(-33, 103, 66, 26, 4, edge) +
    repeat(5, (i) => box(-30, 105 + i * 5, 60, 2, 1, "#8198aa")) +
    path(
      "M-82 166Q0 176 82 166L82 177Q0 188 -82 177Z",
      "url(#blue)",
      "#27517a",
    ) +
    box(-72, 185, 144, 9, 2, rubber) +
    repeat(11, (i) => box(-66 + i * 12, 186, 7, 5, 1, alloy))
  );
}
function axle(y: number, drive: boolean, steer: boolean) {
  return (
    `<g transform="translate(0 ${y})">` +
    box(-113, -9, 226, 18, 4) +
    mirror(
      box(55, -32, 14, 64, 4, rubber) +
        box(59, -29, 5, 58, 2, alloy) +
        dot(61, -24, 5) +
        dot(61, 24, 5) +
        box(68, -16, 14, 32, 4) +
        box(41, -17, 13, 34, 2, "url(#blue)") +
        path("M11 10L42 25", "none", edge, 6) +
        path("M11 10L42 25", "none", alloy, 2),
    ) +
    (drive
      ? dot(0, 0, 24, rubber) +
        dot(0, 0, 19) +
        dot(0, 0, 13, edge) +
        repeat(8, (i) =>
          dot(
            16 * Math.sin((i * Math.PI) / 4),
            16 * Math.cos((i * Math.PI) / 4),
            1.7,
            white,
          ),
        )
      : steer
        ? ""
        : box(-27, -5, 54, 10, 3, edge)) +
    "</g>"
  );
}
function tank(y: number) {
  return mirror(
    box(-103, y, 47, 75, 8, "url(#panel)") +
      repeat(2, (i) => box(-103, y + 12 + i * 46, 47, 6, 1, edge)) +
      dot(-81, y + 29, 6) +
      box(-86, y + 55, 12, 2, 1, white),
  );
}
function hitch(y: number) {
  return (
    `<g transform="translate(0 ${y})">` +
    box(-43, -39, 86, 79, 5, edge) +
    path(
      "M-38 36L-45 -4C-46 -63 46 -63 45 -4L38 36H22L6 5A10 10 0 1 0 -6 5L-22 36Z",
      "url(#tread)",
      "#819eb6",
      2,
    ) +
    mirror(
      path(
        "M-29 25L-35 -4Q-34 -29 -8 -32M-23 11L-27 -4Q-26 -21 -9 -24",
        "none",
        "#657c94",
        2,
      ) + dot(-38, -14, 2.5, alloy),
    ) +
    "</g>"
  );
}
export function chassis(layout: string) {
  const { vehicle, axles } = axleLayouts[layout],
    ys = axleYs(layout),
    end = ys.at(-1)! + 56;
  const trailer = vehicle === "carreta",
    tractor = vehicle === "cavalo";
  const bedY = trailer ? 15 : 201;
  const bed =
    box(-115, bedY, 230, end - bedY + 5, 4, edge) +
    box(-109, bedY + 5, 218, end - bedY - 6, 2, "url(#panel)") +
    repeat(Math.floor((end - bedY) / 22), (i) =>
      box(-106, bedY + 9 + i * 22, 212, 4, 1, steel, "#637993"),
    ) +
    mirror(
      repeat(Math.floor((end - bedY) / 47), (i) =>
        box(-116, bedY + 8 + i * 47, 6, 12, 1, "#e69b17"),
      ),
    );
  return (
    `<g transform="translate(${CX} 0)">` +
    (!tractor ? bed : "") +
    (!tractor ? box(-67, bedY + 10, 134, end - bedY - 16, 0, "#1b3047") : "") +
    mirror(
      box(-54, 70, 14, end - 66, 2) +
        box(-51, 72, 6, end - 70, 1, edge) +
        repeat(Math.floor((end - 83) / 22), (i) =>
          dot(-48, 82 + i * 22, 2, alloy),
        ),
    ) +
    repeat(Math.floor((end - 88) / 56), (i) =>
      box(-40, 80 + i * 56, 80, 10, 1),
    ) +
    (trailer
      ? dot(0, 63, 26) +
        dot(0, 63, 14, rubber) +
        dot(0, 63, 7) +
        box(-125, 187, 250, 13, 3) +
        mirror(box(-128, 178, 16, 33, 2))
      : box(-10, 182, 20, end - 206, 6) +
        box(-32, 171, 64, 67, 10, "url(#tread)") +
        repeat(7, (i) => box(-24, 183 + i * 7, 48, 3, 1, steel)) +
        tank(200)) +
    ys
      .map((y, i) => axle(y, axles[i].kind === "tracao", i === 0 && !trailer))
      .join("") +
    (trailer ? "" : cabin()) +
    (tractor ? hitch(ys[1] + (ys.length === 3 ? 54 : -40)) : "") +
    box(-100, end, 200, 12, 2, steel) +
    mirror(
      box(-99, end, 42, 12, 2, rubber) +
        box(-97, end + 2, 21, 8, 1, "#fb5b49") +
        box(-76, end + 2, 10, 8, 1, "#ffaf30") +
        box(-63, end + 2, 5, 8, 1, white),
    ) +
    "</g>"
  );
}
export const tread =
  box(0, 0, TW, TH, 7, "url(#tread)", "#06101a") +
  repeat(
    4,
    (i) =>
      path(`M${6 + i * 8} 3v84`, "none", "#030912", 2.4) +
      path(`M${7 + i * 8} 4v82`, "none", "#526578", 0.7),
  ) +
  repeat(10, (i) =>
    path(
      `M1 ${4 + i * 8}l5 4m1 0 6 -3m3 1 4 2m3 -3 6 3m2 0 4 -4`,
      "none",
      "#020b15",
      1.5,
    ),
  );
