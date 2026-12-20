// Cópia de avaliação. Sem cookies, acesso à API ou envio de formulários.
import { build } from "esbuild";
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
const read = (p) => readFileSync(p, "utf8");
const data = (path, type) =>
  "data:" + type + ";base64," + readFileSync(path).toString("base64");
const assets = Object.fromEntries(
  ["campo", "frota", "cabine", "estrada", "intelligence", "painel"].map((k) => [
    k,
    data("apps/web/public/site/" + k + ".webp", "image/webp"),
  ]),
);
const css = read("apps/web/app/site/site.css").replaceAll(
  "/syswork.webp",
  data("apps/web/public/syswork.webp", "image/webp"),
);
const font = data(
  "node_modules/@fontsource-variable/geist/files/geist-latin-wght-normal.woff2",
  "font/woff2",
);
const code = read("apps/web/app/site/experience.tsx")
  .replace(
    '"url(/site/" + photos[n] + ".webp)"',
    '"url("+assets[photos[n]]+")"',
  )
  .replaceAll('"/site/painel.webp"', "assets.painel")
  .replaceAll('"/site/intelligence.webp"', "assets.intelligence")
  .replace(/src="\/site\/(\w+)\.webp"/g, "src={assets.$1}");
if (code.includes("url(/site/")) throw Error("Revisar caminhos das fotos");
const result = await build({
  stdin: {
    contents:
      code +
      `
import {createRoot} from "react-dom/client";
import {flushSync} from "react-dom";
const assets=${JSON.stringify(assets)};
const root=createRoot(document.getElementById('root'));
function show(){
 flushSync(()=>root.render(location.hash==="#contato"?<Contact/>:<Landing/>));
 const target=document.getElementById(location.hash.slice(1));
 if(target)target.scrollIntoView();else window.scrollTo(0,0);
}
document.addEventListener('click',e=>{
 const a=e.target.closest('a');
 if(!a)return;
 const href=a.getAttribute("href");
 if(!href.startsWith("/"))return;
 e.preventDefault();
 if(href==="/"){document.getElementById("offline-login").showModal();return}
 location.hash=href==='/site/contato'?'contato':href.split("#")[1]||'inicio';
});
window.onhashchange=show;
show();`,
    loader: "tsx",
    resolveDir: "apps/web/app/site",
  },
  define: {
    "process.env.NEXT_PUBLIC_LOCAL_REVIEW": '"1"',
    "process.env.NODE_ENV": '"production"',
  },
  bundle: true,
  write: false,
  minify: true,
  jsx: "automatic",
});
mkdirSync("artifacts", { recursive: true });
writeFileSync(
  "artifacts/Syswork-5.3.html",
  `<!doctype html><html lang="pt-BR"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><meta http-equiv="Content-Security-Policy" content="default-src 'none';img-src data:;script-src 'unsafe-inline';style-src 'unsafe-inline';font-src data:;base-uri 'none';form-action 'none'"><!-- ${read("node_modules/@fontsource-variable/geist/LICENSE")} -->
<title>Syswork · Prévia de avaliação</title><style>@font-face{font-family:"Geist Variable";src:url(${font})}*{box-sizing:border-box}body{margin:0;font:16px "Geist Variable"}button,input,select{font:inherit}button{cursor:pointer;display:inline-flex;align-items:center;gap:8px;justify-content:center}button:disabled{opacity:.6;cursor:default}dialog{max-width:340px;border:none;border-radius:12px;padding:24px}${css}</style><div id="root"></div><dialog id="offline-login">O acesso autenticado está disponível na aplicação conectada. Esta prévia não coleta credenciais.<form method="dialog"><button>Fechar</button></form></dialog><script>${result.outputFiles[0].text.replaceAll("</script", "<\\/script")}</script></html>`,
);
