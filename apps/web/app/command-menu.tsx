"use client";
import { useEffect, useState } from "react";
import { Search, CornerDownLeft } from "lucide-react";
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
  const results = links.filter((l) =>
    l.name.toLocaleLowerCase("pt").includes(q.trim().toLocaleLowerCase("pt")),
  );
  useEffect(() => {
    const shortcut = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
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
          Use as setas e Enter para abrir uma ferramenta.
        </DialogDescription>
        <input
          aria-label="Buscar ferramenta"
          value={q}
          onChange={(e) => {
            query(e.target.value);
            select(0);
          }}
          onKeyDown={(e) => {
            if (!results.length) return;
            if (["ArrowDown", "ArrowUp"].includes(e.key)) {
              e.preventDefault();
              select(
                (index + results.length + (e.key === "ArrowDown" ? 1 : -1)) %
                  results.length,
              );
            }
            if (e.key === "Enter") {
              location.hash = "/" + results[index].key;
              set(false);
            }
          }}
        />
        <div className="quickTools">
          {results.map((l, i) => (
            <a
              key={l.key}
              href={"#/" + l.key}
              onClick={() => set(false)}
              aria-current={i === index}
            >
              {l.name}
              {i === index && <CornerDownLeft size={15} />}
            </a>
          ))}
          {!results.length && (
            <p role="status">Nenhuma ferramenta encontrada.</p>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
