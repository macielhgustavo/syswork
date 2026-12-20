// Microbenchmark da preparação vetorial. Não mede React, DOM, FPS ou rede.
import { strictEqual } from "node:assert";
import { performance } from "node:perf_hooks";
import { axleLayouts, positionsOf } from "../packages/domain/frota";
import { arrange, chassis } from "../apps/web/app/materials";

const layouts = Object.keys(axleLayouts).map((layout) => ({
  layout,
  positions: positionsOf(layout, 1),
}));
function simulate(reuse: boolean) {
  let checksum = 0;
  for (const { layout, positions } of layouts) {
    const prepare = () => ({
      geometry: arrange(layout, positions),
      drawing: chassis(layout),
    });
    const first = prepare();
    for (let n = 0; n < 1000; n++) {
      const { geometry, drawing } = reuse || !n ? first : prepare();
      checksum +=
        geometry.spots.get(positions[n % positions.length].code)!.y +
        drawing.length;
    }
  }
  return checksum;
}
strictEqual(simulate(false), simulate(true));
const samples = [[], []] as number[][];
for (let n = 0; n < 16; n++)
  for (const reuse of n % 2 ? [0, 1] : [1, 0]) {
    const start = performance.now();
    const checksum = simulate(Boolean(reuse));
    samples[reuse].push(performance.now() - start);
    if (!checksum) throw Error("Geometria vazia");
  }
console.log(
  process.version,
  process.arch,
  layouts.length,
  "geometrias, 1000 interações cada",
);
console.log(
  "Medianas em ms, recalcular e reutilizar",
  samples.map((set) => {
    set.sort((a, b) => a - b);
    return ((set[7] + set[8]) / 2).toFixed(3);
  }),
);
