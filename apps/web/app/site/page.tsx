import { Landing } from "./experience";
import { meta } from "./meta";
import "./site.css";
export const metadata = meta(
  "/site",
  "Syswork · Inteligência de pneus e gestão de frota",
  "Explore o mapa de pneus, compare o custo por quilômetro e conecte o pátio à manutenção da sua transportadora.",
);
export default function Page() {
  return (
    <>
      <link rel="preload" href="/site/estrada.webp" as="image" />
      <Landing />
    </>
  );
}
