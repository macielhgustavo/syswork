import test from "node:test";
import assert from "node:assert/strict";
import {
  axleLayouts,
  checkOdometer,
  closedKm,
  cpk,
  formatCpk,
  inspection,
  nextStatus,
  parseDot,
  positionOf,
  positionsOf,
  rotationKm,
  stintKm,
  tireCpk,
} from "../packages/domain/frota";

test("F1: posições geradas pelos modelos de eixos", () => {
  const p = positionsOf("cavalo_6x2").map((x) => x.code);
  assert.deepEqual(p, [
    "1E", "1D",
    "2EE", "2EI", "2DI", "2DE",
    "3EE", "3EI", "3DI", "3DE",
    "E1",
  ]);
  assert.equal(positionsOf("carreta_3e", 2).length, 14);
  assert.equal(positionsOf("cavalo_4x2", 0).length, 6);
  for (const layout of Object.keys(axleLayouts)) {
    const codes = positionsOf(layout).map((x) => x.code);
    assert.equal(new Set(codes).size, codes.length, layout);
  }
  assert.throws(() => positionsOf("bitrem_9e"));
  assert.throws(() => positionsOf("cavalo_4x2", 3));
});

test("F1: ciclo de vida do pneu aceita só transições válidas", () => {
  assert.equal(nextStatus("estoque", "montagem"), "montado");
  assert.equal(nextStatus("montado", "rodizio"), "montado");
  assert.equal(nextStatus("montado", "retirada"), "estoque");
  assert.equal(nextStatus("estoque", "envio_recapagem"), "recapagem");
  assert.equal(nextStatus("recapagem", "retorno_recapagem"), "estoque");
  assert.equal(nextStatus("montado", "conserto"), "montado");
  assert.equal(nextStatus("recapagem", "descarte"), "descartado");
  assert.throws(() => nextStatus("montado", "descarte"), /retirada|não é permitida/);
  assert.throws(() => nextStatus("descartado", "montagem"));
  assert.throws(() => nextStatus("montado", "montagem"));
  assert.throws(() => nextStatus("montado", "envio_recapagem"));
});

test("F1: hodômetro não regride e km por período", () => {
  assert.equal(stintKm(100_000, 145_500), 45_500);
  assert.throws(() => stintKm(100_000, 99_999), /menor/);
  assert.throws(() => checkOdometer(null, -1));
  assert.throws(() => checkOdometer(null, 1.5));
  assert.equal(checkOdometer(10, 10), 10);
});

test("F1: CPK inteiro, half-up, com compra, recapagem e conserto", () => {
  // R$ 2.000,00 em 80.000 km = R$ 0,0250/km = 2500 milésimos de centavo
  assert.equal(cpk(200_000, 80_000), 2500);
  // 1 centavo em 3 km = 333,33 -> 333
  assert.equal(cpk(1, 3), 333);
  // 2 centavos em 3 km = 666,67 -> 667
  assert.equal(cpk(2, 3), 667);
  assert.equal(cpk(100, 0), null);
  assert.throws(() => cpk(-1, 10));
  assert.throws(() => cpk(10, -1));

  const r = tireCpk([
    { life: 0, costCents: 220_000, km: 90_000 }, // pneu novo
    { life: 1, costCents: 65_000 + 8_000, km: 60_000 }, // recapagem + conserto
  ]);
  assert.equal(r.costCents, 293_000);
  assert.equal(r.km, 150_000);
  assert.equal(r.cpk, 1953); // 293000*1000/150000 = 1953,33
  assert.equal(r.byLife[1].cpk, 1217); // 73000*1000/60000 = 1216,67
  assert.equal(formatCpk(2500), "R$\u00a00,0250/km");
  assert.equal(formatCpk(null), "—");
});

test("F1: aferição com 3 sulcos e pressão", () => {
  assert.deepEqual(inspection([82, 75, 80], 110), {
    minGroove: 75,
    belowLegal: false,
  });
  assert.equal(inspection([20, 15, 18], 100).belowLegal, true);
  assert.throws(() => inspection([301, 10, 10], 100));
  assert.throws(() => inspection([10, 10, 10], 201));
  assert.throws(() => inspection([10, 10.5, 10], 100));
});

test("F1: DOT semana/ano", () => {
  assert.deepEqual(parseDot("2324"), { week: 23, year: 2024 });
  assert.throws(() => parseDot("5424"));
  assert.throws(() => parseDot("23A4"));
});

const slot = (code: string) => positionOf("cavalo_6x2", 2, code);
for (const [from, to, run, reverseRun] of [
  ["1E", "2EI", null, null],
  ["1E", "E1", 5000, 0],
  ["E1", "E2", null, null],
] as const) {
  test(`F1.1: períodos independentes de ${from} e ${to} no rodízio`, () => {
    assert.deepEqual(rotationKm(slot(from), slot(to), 10000, 15000), {
      mountedKm: run === null ? 10000 : 15000, kmRun: run,
    });
    assert.deepEqual(rotationKm(slot(to), slot(from), 12000, 15000), {
      mountedKm: reverseRun === null ? 12000 : 15000, kmRun: reverseRun,
    });
  });
}

test("F1.1: limites de posição, retirada e hodômetro ausente ou regressivo", () => {
  assert.throws(() => positionOf("cavalo_6x2", 1, "E2"));
  assert.throws(() => slot("1EE"));
  assert.throws(() => rotationKm(slot("1E"), slot("1E"), 0, 1));
  assert.throws(() => rotationKm(slot("E1"), slot("1E"), 0, null));
  assert.throws(() => rotationKm(slot("1E"), slot("E1"), 0, null));
  assert.throws(() => rotationKm(slot("E1"), slot("E2"), 10, 9));
  assert.deepEqual(rotationKm(slot("1E"), slot("1D"), 10, null), {
    mountedKm: 10, kmRun: null,
  });
  assert.equal(closedKm(slot("E1"), 100, 500), 0);
  assert.equal(closedKm(slot("1E"), 100, 500), 400);
  assert.throws(() => closedKm(slot("E1"), 100, 99));
});

test("F1.1: CPK da carcaça pode ultrapassar o limite de km de uma vida", () => {
  const result = tireCpk([
    { life: 0, costCents: 220000, km: 8000000 },
    { life: 1, costCents: 65000, km: 7000000 },
  ]);
  assert.equal(result.cpk, 19);
  assert.deepEqual(result.byLife.map((l) => l.cpk), [28, 9]);
  assert.throws(() => cpk(1, 100000001));
});

import {check,contrast} from "../apps/web/app/signature";
test("triagem é inclusiva em 2 mm e não interpreta ausência como normal",()=>{
  const base={min_groove:51,level:"ok"};
  assert.equal(check({...base,spread:19}),null);
  assert.equal(check({...base,spread:20})?.label,"Repetir");
  assert.equal(check({...base,min_groove:null})?.label,"Aferir");
  assert.equal(check({min_groove:15,level:"critico",spread:20})?.priority,"Alta");
});
test("comparação não atribui ao eixo uma leitura anterior ao rodízio em outra posição",()=>{
  const slot=(code:string,min_groove:number)=>({code,axle:1,tire:{id:code,vehicle:"A",inspected_vehicle:"A",size:"295",life:0,min_groove,inspected_at:"2026-01-01",inspected_position:code}} as Parameters<typeof contrast>[0]);
  const a=slot("1E",59),b=slot("1D",38);
  assert.equal(contrast(a,b),21);
  assert.equal(contrast(a,{...b,axle:2}),null);
  assert.equal(contrast(a,{...b,tire:{...b.tire!,life:1}}),null);
  assert.equal(contrast(a,{...b,tire:{...b.tire!,inspected_position:"2D"}}),null);
});
