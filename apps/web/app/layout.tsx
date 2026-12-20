import "@fontsource-variable/geist";
import "./style.css";
import "./operations.css";
import "./system.css";
import "./finish.css";
import "./intelligence.css";
import "./signature.css";
import "./studio.css";
import "./master.css";
import type { Metadata } from "next";
export const metadata: Metadata = {
  title: "Syswork · Gestão operacional",
  description: "Oficinas, veículos e pneus da frota.",
  manifest: "/manifest.webmanifest",
  icons: { icon: "/icon-192.png" },
};
export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="pt-BR" suppressHydrationWarning>
      <body>{children}</body>
    </html>
  );
}
