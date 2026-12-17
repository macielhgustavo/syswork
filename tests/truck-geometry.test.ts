import test from "node:test";
import assert from "node:assert/strict";
import { axleLayouts, positionsOf } from "../packages/domain/frota";
import { arrange, CX, TH, TW, WIDTH } from "../apps/web/app/fleet-geometry";

const mirror: Record<string, string> = {
  E: "D",
  D: "E",
  EE: "DE",
  DE: "EE",
  EI: "DI",
  DI: "EI",
};

test("mapa de eixos: todos os modelos cabem no desenho e nenhum pneu se sobrepõe", () => {
  for (const layout of Object.keys(axleLayouts))
    for (const spares of [0, 1, 2]) {
      const positions = positionsOf(layout, spares);
      const { spots, height } = arrange(layout, positions);
      assert.equal(spots.size, positions.length, layout);
      const boxes = [...spots].map(([code, s]) => ({ code, ...s }));
      for (const b of boxes) {
        assert.ok(
          b.x >= 0 && b.x + TW <= WIDTH,
          layout + " " + b.code + " fora na largura",
        );
        assert.ok(
          b.y >= 16 && b.y + TH <= height,
          layout + " " + b.code + " fora na altura",
        );
      }
      for (const [i, a] of boxes.entries())
        for (const b of boxes.slice(i + 1))
          assert.ok(
            a.x + TW <= b.x ||
              b.x + TW <= a.x ||
              a.y + TH <= b.y ||
              b.y + TH <= a.y,
            layout + ": " + a.code + " sobrepõe " + b.code,
          );
    }
});

test("mapa de eixos: esquerda e direita são espelhadas em torno do centro", () => {
  for (const layout of Object.keys(axleLayouts)) {
    const { spots } = arrange(layout, positionsOf(layout, 1));
    for (const [code, s] of spots) {
      if (code.startsWith("E") && code.length === 2 && /\d/.test(code[1]))
        continue; // estepe
      const other = spots.get(code[0] + mirror[code.slice(1)]);
      assert.ok(other, layout + " sem par para " + code);
      assert.equal(
        CX - (s.x + TW / 2),
        other.x + TW / 2 - CX,
        layout + " " + code,
      );
      assert.equal(s.y, other.y, layout + " " + code);
    }
  }
});

test("cada conjunto tem um diferencial por tração, posições completas e folga entre eixos", async()=>{
 const {chassis,axleYs}=await import("../packages/domain/vehicle-art");
 for(const [layout,spec] of Object.entries(axleLayouts)){
   const ys=axleYs(layout);
   assert.equal(ys.length,spec.axles.length);
   assert.ok(ys.every((y,i)=>!i||y-ys[i-1]>TH));
   const xml=chassis(layout);
   assert.doesNotMatch(xml,/NaN|undefined|<script/);
   assert.equal(xml.match(/r="24"/g)?.length??0,spec.axles.filter(a=>a.kind==="tracao").length);
   for(const [i,axle] of spec.axles.entries())assert.equal(positionsOf(layout,2).filter(p=>p.axle===i+1).length,axle.dual?4:2);
 }
});
