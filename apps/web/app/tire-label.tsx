import { toQR } from "toqr";
import { tireLabel } from "../../../packages/domain/tire-qr";

export function TireLabel({ id, fire }: { id: string; fire: string }) {
  function print() {
    const matrix = toQR(tireLabel(id), 3);
    const side = Math.sqrt(matrix.length);
    const popup = window.open("", "_blank", "width=440,height=560");
    if (!popup) {
      window.alert(
        "Permita abrir a janela de impressão para gerar a etiqueta.",
      );
      return;
    }
    popup.opener = null;
    const doc = popup.document;
    doc.title = "Etiqueta Syswork";
    const canvas = doc.createElement("canvas");
    canvas.width = canvas.height = (side + 8) * 12;
    const ctx = canvas.getContext("2d")!;
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = "#000";
    matrix.forEach((bit, i) => {
      if (bit)
        ctx.fillRect(
          (4 + (i % side)) * 12,
          (4 + Math.floor(i / side)) * 12,
          12,
          12,
        );
    });
    canvas.style.cssText = "display:block;width:40mm;margin:auto";
    canvas.setAttribute("aria-label", "QR Code do pneu " + fire);
    doc.body.style.cssText =
      "font: bold 14pt system-ui; text-align:center;width:48mm;overflow-wrap:anywhere";
    doc.body.append("SYSWORK", canvas, fire);
    popup.focus();
    popup.print();
  }
  return <button onClick={print}>Imprimir etiqueta QR</button>;
}
