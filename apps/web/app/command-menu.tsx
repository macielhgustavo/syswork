"use client";
import { api } from "../lib/model";
import { useWork } from "../lib/context";
import type { Vehicle, Tire, Rows } from "./fleet-shared";
import { can } from "../../../packages/domain";
const normalized = (s: string) =>
  s
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
type Match = { key: string; name: string; hint?: string };
import { useEffect, useState } from "react";
import {
  Search,
  CornerDownLeft,
  Truck,
  CircleDot,
  ClipboardPen,
  ArrowUpRight,
} from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
  DialogTrigger,
} from "../components/ui/dialog";
export default function CommandMenu({
  links,
}: {
  links: { key: string; name: string }[];
}) {
  const [open, set] = useState(false),
    [q, query] = useState(""),
    [index, select] = useState(0);
  const { me, online, revision } = useWork();
  const fleet =
    me.segment === "transportadora" &&
    links.some((l) => l.key === "pneus") &&
    links.some((l) => l.key === "veiculos") &&
    can(me.role, "fleet_view");
  const term = q.trim();
  const lookup = open && fleet && online && term.length >= 2;
  const [found, record] = useState<{
    term: string;
    items: Match[];
    failure?: boolean;
  }>();
  const [vehicles, saveVehicles] = useState<Vehicle[]>();
  useEffect(() => {
    if (!lookup || vehicles) return;
    let live = true;
    api<Rows<Vehicle>>("frota/vehicles", "GET", undefined, me.member)
      .then((d) => {
        if (live) saveVehicles(d.rows);
      })
      .catch(() => {
        if (live) saveVehicles([]);
      });
    return () => {
      live = false;
    };
  }, [lookup, vehicles, me.member]);
  useEffect(() => {
    if (!open) {
      saveVehicles(undefined);
      record(undefined);
    }
  }, [open, revision]);
  useEffect(() => {
    if (!lookup) {
      record(undefined);
      return;
    }
    let live = true;
    const timer = setTimeout(() => {
      api<Rows<Tire>>(
        "frota/tires?q=" + encodeURIComponent(term),
        "GET",
        undefined,
        me.member,
      )
        .then((d) => {
          if (!live) return;
          const items: Match[] = d.rows
            .filter((t) => normalized(t.fire_number).includes(normalized(term)))
            .slice(0, 8)
            .flatMap((t) => [
              {
                key: "pneus/" + t.id,
                name: t.fire_number,
                hint: t.plate || "Pneu",
              },
              ...(can(me.role, "inspect") &&
              t.status !== "descartado" &&
              normalized(t.fire_number) === normalized(term)
                ? [
                    {
                      key: "pneus/" + t.id + "/aferir",
                      name: "Aferir " + t.fire_number,
                      hint: "Abrir formulário",
                    },
                  ]
                : []),
            ]);
          record({ term, items });
        })
        .catch(() => {
          if (live) record({ term, items: [], failure: true });
        });
    }, 105);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [lookup, term, me.member, revision]);
  const results: Match[] = links.filter((l) =>
    normalized(l.name).includes(normalized(term)),
  );
  if (lookup) {
    results.push(
      ...(vehicles || [])
        .filter(
          (v) =>
            normalized(v.plate)
              .replace(/[-\s]/g, "")
              .includes(normalized(term).replace(/[-\s]/g, "")) &&
            normalized(term).replace(/[-\s]/g, "").length >= 2,
        )
        .slice(0, 6)
        .map((v) => ({
          key: "painel/" + v.id,
          name: v.plate,
          hint: "Mapa de eixos",
        })),
    );
    if (found?.term === term) results.push(...found.items);
  }
  const current = Math.min(index, Math.max(0, results.length - 1));
  const activeKey = results[current]?.key;
  useEffect(() => {
    if (open)
      document
        .querySelector(".quickTools [aria-current=true]")
        ?.scrollIntoView({ block: "nearest" });
  }, [current, open, activeKey]);
  useEffect(() => {
    const shortcut = (e: KeyboardEvent) => {
      if (
        !e.repeat &&
        (e.metaKey || e.ctrlKey) &&
        e.key.toLowerCase() === "k"
      ) {
        e.preventDefault();
        set((x) => !x);
      }
    };
    window.addEventListener("keydown", shortcut);
    return () => window.removeEventListener("keydown", shortcut);
  }, []);
  useEffect(() => {
    if (!open) {
      query("");
      select(0);
    }
  }, [open]);
  return (
    <Dialog open={open} onOpenChange={set}>
      <DialogTrigger asChild>
        <button
          className="launcher"
          aria-label="Buscar ferramentas"
          aria-keyshortcuts="Control+k Meta+k"
        >
          <Search size={16} />
          <span>Buscar ferramentas</span>
          <kbd>Ctrl K</kbd>
        </button>
      </DialogTrigger>
      <DialogContent>
        <DialogTitle>Ir para</DialogTitle>
        <DialogDescription className="text-sm text-subtle">
          {fleet
            ? "Seções, placas e números de fogo · " + me.unit
            : "Use as setas e Enter para abrir uma ferramenta."}
        </DialogDescription>
        <input
          aria-label="Buscar ferramenta"
          autoComplete="off"
          aria-controls="quickResults"
          aria-describedby="quickKey"
          maxLength={40}
          placeholder={
            fleet ? "Digite uma placa, fogo ou seção" : "Buscar seção"
          }
          value={q}
          onChange={(e) => {
            query(e.target.value);
            select(0);
          }}
          onKeyDown={(e) => {
            if (!results.length || e.nativeEvent.isComposing) return;
            if (e.altKey && (e.key === "Home" || e.key === "End")) {
              e.preventDefault();
              select(e.key === "Home" ? 0 : results.length - 1);
              return;
            }
            if (["ArrowDown", "ArrowUp"].includes(e.key)) {
              e.preventDefault();
              select(
                (current + results.length + (e.key === "ArrowDown" ? 1 : -1)) %
                  results.length,
              );
            }
            if (e.key === "Enter") {
              location.hash = "/" + results[current].key;
              set(false);
            }
          }}
        />
        <span id="quickKey" aria-live="polite" className="sr-only">
          {results.length > 0
            ? results[current].name +
              " · " +
              (current + 1) +
              " de " +
              results.length
            : ""}
        </span>
        <div className="quickTools" id="quickResults">
          {results.map((l, i) => (
            <a
              key={l.key}
              href={"#/" + l.key}
              onClick={() => set(false)}
              aria-current={i === current}
            >
              {l.key.endsWith("/aferir") ? (
                <ClipboardPen size={16} />
              ) : l.key.startsWith("painel/") ? (
                <Truck size={16} />
              ) : l.key.startsWith("pneus/") ? (
                <CircleDot size={16} />
              ) : (
                <ArrowUpRight size={16} />
              )}
              <b>{l.name}</b>
              {l.hint && <small>{l.hint}</small>}
              {i === current && <CornerDownLeft size={15} />}
            </a>
          ))}
          <div role="status">
            {lookup && (found?.term !== term || !vehicles)
              ? "Buscando na filial…"
              : lookup && found?.failure
                ? "Consulta de pneus indisponível."
                : fleet && !online
                  ? "Sem conexão · apenas seções."
                  : !results.length
                    ? "Nenhum resultado."
                    : ""}
          </div>
        </div>
        <div className="keyManual">
          <span>↑ ↓　Selecionar</span>
          <span>Enter　Abrir</span>
          <span>Esc　Fechar</span>
        </div>
      </DialogContent>
    </Dialog>
  );
}
