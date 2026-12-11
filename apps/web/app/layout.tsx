import "@fontsource-variable/geist";
import "./style.css";
import type { Metadata } from "next";
export const metadata: Metadata = {
  title: "Syswork · Gestão da oficina",
  description: "Ordens de serviço e gestão operacional da oficina.",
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
