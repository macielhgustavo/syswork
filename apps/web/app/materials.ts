// Apenas o acabamento da vista web. Eixos, encaixes e posições vêm do domínio.
import { TH, TW, chassis as frame } from "../../../packages/domain/vehicle-art";
export {
  TH,
  TW,
  CX,
  WIDTH,
  arrange,
} from "../../../packages/domain/vehicle-art";
const finish = (id: string, colors: string[], vertical = false) =>
  `<linearGradient id="${id}" x1="0" y1="0" x2="${vertical ? 0 : 1}" y2="${vertical ? 1 : 0}">${colors.map((c, i) => `<stop offset="${i / (colors.length - 1)}" stop-color="${c}"/>`).join("")}</linearGradient>`;
export const paints = [
  finish("steel", ["#43505c", "#65717c", "#505c68"]),
  finish("panel", ["#b7c2ca", "#d4dce2", "#b8c5cf"]),
  finish("glass", ["#182736", "#304353"], true),
  finish("paint", ["#e5eaef", "#d5dde4"], true),
  finish("blue", ["#526679", "#607487"]),
  finish("tread", ["#10171c", "#282f35", "#252d34", "#161d24"]),
].join("");
export function chassis(layout: string) {
  const base = frame(layout);
  if (layout.startsWith("carreta")) return base;
  // Rebaixos da cobertura e canais de escoamento, no referencial da cabine.
  return (
    base +
    `<g transform="translate(300 0)" fill="none" stroke-width="1">
 <path d="M-95 44 Q0 18 95 44 M-80 79 Q0 65 80 79" stroke="#84939e"/>
 <path d="M-70 22Q0 12 70 22 M-84 89L-81 157 M84 89L81 157" stroke="#f1f4f6"/>
 <path d="M-76 90L-74 159Q0 173 74 159L76 90 M-47 145H47" stroke="#8b99a5"/>
 <path d="M-67 167Q0 174 67 167" stroke="#bdc8d0" stroke-width="3"/>
 </g>`
  );
}
const grooves = Array.from({ length: 4 }, (_, i) => {
  const x = 6 + i * 8;
  const cuts = Array.from({ length: 8 }, () => "l.65 5 -.65 5").join("");
  return `<path d="M${x} 5${cuts}" stroke="#090e13" stroke-width="2.3"/><path d="M${x + 1.45} 5${cuts}" stroke="#525960" stroke-width=".75"/>`;
}).join("");
const shoulders = Array.from({ length: 10 }, (_, index) => {
  const y = 8 + index * 8;
  return `<path d="M1 ${y}l3 1.7m28 0 3 -1.7" stroke="#69737b" stroke-width=".65"/>`;
}).join("");
const blocks = Array.from({ length: 12 }, (_, i) => {
  const y = 5 + i * 7;
  return `<path d="M1 ${y}l5 3m1 0 6 -2m2 .2 6 1.6m2 .2 6 -2m1.5 2 4.5 -3" stroke="#0b1116" stroke-width="1.45"/>
 <path d="M2 ${y + 2}l3.5 2m2.5 0 4 -1.4m4 .5 4 1m4 -.2 4 -1.3m3 1.2 3 -1.7" stroke="#42494f" stroke-width=".7"/>`;
}).join("");
export const tread = `<g fill="none" stroke-linejoin="round">
<path d="M6 1Q18 -1 30 1Q35 2 35 9Q37 45 35 81Q35 88 30 89Q18 91 6 89Q1 88 1 81Q-1 45 1 9Q1 2 6 1Z" fill="url(#tread)" stroke="#10161a"/>
<rect x="2" y="3" width="${TW - 4}" height="${TH - 6}" rx="6" stroke="#41474e"/>${grooves}${blocks}${shoulders}</g>`;
