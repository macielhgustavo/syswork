// Cópia de avaliação. Sem cookies, acesso à API ou envio de formulários.
import { build } from "esbuild";
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
const read = (p) => readFileSync(p, "utf8");
const data = (path, type) =>
  "data:" + type + ";base64," + readFileSync(path).toString("base64");
const assets = Object.fromEntries(
  ["campo", "frota", "cabine", "estrada", "intelligence"].map((k) => [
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
 if(href==="/"){document.querySelector("dialog").showModal();return}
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
  `<!doctype html><html lang="pt-BR"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><meta http-equiv="Content-Security-Policy" content="default-src 'none';img-src data:;script-src 'unsafe-inline';style-src 'unsafe-inline';font-src data:;base-uri 'none';form-action 'none'"><!-- Copyright 2024 The Geist Project Authors (https://github.com/vercel/geist-font) Geist-Italic[wght].ttf: Copyright 2024 The Geist Project Authors (https://github.com/vercel/geist-font)

This Font Software is licensed under the SIL Open Font License, Version 1.1.
This license is copied below, and is also available with a FAQ at:
http://scripts.sil.org/OFL


—————————————————————————————-
SIL OPEN FONT LICENSE Version 1.1 - 26 February 2007
—————————————————————————————-

PREAMBLE
The goals of the Open Font License (OFL) are to stimulate worldwide
development of collaborative font projects, to support the font creation
efforts of academic and linguistic communities, and to provide a free and
open framework in which fonts may be shared and improved in partnership
with others.

The OFL allows the licensed fonts to be used, studied, modified and
redistributed freely as long as they are not sold by themselves. The
fonts, including any derivative works, can be bundled, embedded,
redistributed and/or sold with any software provided that any reserved
names are not used by derivative works. The fonts and derivatives,
however, cannot be released under any other type of license. The
requirement for fonts to remain under this license does not apply
to any document created using the fonts or their derivatives.

DEFINITIONS
"Font Software" refers to the set of files released by the Copyright
Holder(s) under this license and clearly marked as such. This may
include source files, build scripts and documentation.

"Reserved Font Name" refers to any names specified as such after the
copyright statement(s).

"Original Version" refers to the collection of Font Software components as
distributed by the Copyright Holder(s).

"Modified Version" refers to any derivative made by adding to, deleting,
or substituting — in part or in whole — any of the components of the
Original Version, by changing formats or by porting the Font Software to a
new environment.

"Author" refers to any designer, engineer, programmer, technical
writer or other person who contributed to the Font Software.

PERMISSION & CONDITIONS
Permission is hereby granted, free of charge, to any person obtaining
a copy of the Font Software, to use, study, copy, merge, embed, modify,
redistribute, and sell modified and unmodified copies of the Font
Software, subject to the following conditions:

1) Neither the Font Software nor any of its individual components,
in Original or Modified Versions, may be sold by itself.

2) Original or Modified Versions of the Font Software may be bundled,
redistributed and/or sold with any software, provided that each copy
contains the above copyright notice and this license. These can be
included either as stand-alone text files, human-readable headers or
in the appropriate machine-readable metadata fields within text or
binary files as long as those fields can be easily viewed by the user.

3) No Modified Version of the Font Software may use the Reserved Font
Name(s) unless explicit written permission is granted by the corresponding
Copyright Holder. This restriction only applies to the primary font name as
presented to the users.

4) The name(s) of the Copyright Holder(s) or the Author(s) of the Font
Software shall not be used to promote, endorse or advertise any
Modified Version, except to acknowledge the contribution(s) of the
Copyright Holder(s) and the Author(s) or with their explicit written
permission.

5) The Font Software, modified or unmodified, in part or in whole,
must be distributed entirely under this license, and must not be
distributed under any other license. The requirement for fonts to
remain under this license does not apply to any document created
using the Font Software.

TERMINATION
This license becomes null and void if any of the above conditions are
not met.

DISCLAIMER
THE FONT SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND,
EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO ANY WARRANTIES OF
MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT
OF COPYRIGHT, PATENT, TRADEMARK, OR OTHER RIGHT. IN NO EVENT SHALL THE
COPYRIGHT HOLDER BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY,
INCLUDING ANY GENERAL, SPECIAL, INDIRECT, INCIDENTAL, OR CONSEQUENTIAL
DAMAGES, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING
FROM, OUT OF THE USE OR INABILITY TO USE THE FONT SOFTWARE OR FROM
OTHER DEALINGS IN THE FONT SOFTWARE.
 -->
<title>Syswork · Prévia de avaliação</title><style>@font-face{font-family:"Geist Variable";src:url(${font})}*{box-sizing:border-box}body{margin:0;font:16px "Geist Variable"}button,input,select{font:inherit}button{cursor:pointer;display:inline-flex;align-items:center;gap:8px;justify-content:center}button:disabled{opacity:.6;cursor:default}dialog{max-width:340px;border:none;border-radius:12px;padding:24px}${css}</style><div id="root"></div><dialog>O acesso autenticado está disponível na aplicação conectada. Esta prévia não coleta credenciais.<form method="dialog"><button>Fechar</button></form></dialog><script>${result.outputFiles[0].text.replaceAll("</script", "<\\/script")}</script></html>`,
);
