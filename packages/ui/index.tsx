import { Layers3, LoaderCircle } from "lucide-react";
import { states, type State } from "../domain";
export function Brand() {
  return (
    <div className="brand">
      <span className="brandmark">
        <Layers3 size={23} strokeWidth={2.4} />
      </span>
      Syswork
    </div>
  );
}
export function Badge({ state }: { state: State }) {
  return (
    <span className={"badge " + state}>
      <i />
      {states[state]}
    </span>
  );
}
export function Busy() {
  return (
    <p className="empty" role="status">
      <LoaderCircle className="spin" size={18} /> Carregando…
    </p>
  );
}
export function Empty({ children }: { children: React.ReactNode }) {
  return <p className="empty">{children}</p>;
}
