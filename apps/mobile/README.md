# Syswork Mobile (nativo)

App nativo Android/iOS do Syswork para a operação de frotas e pneus no pátio,
feito com React Native + Expo + TypeScript. É o mobile operacional simplificado
do dossiê V1: coleta rápida, offline de verdade, sem fingir módulos futuros.

## Telas

- **Login** — e-mail/senha contra a API real; sessão e membership no SecureStore.
- **Visão geral** — usuário, empresa/unidade, contadores de veículos, pneus,
  fila offline e conflitos aguardando conferência.
- **Veículos** — lista, detalhe com mapa de eixos e registro de hodômetro.
- **Pneus** — lista com busca por número de fogo e filtro por situação;
  detalhe com CPK, vidas, aferições e movimentações.
- **Aferição** — sulco externo/central/interno (mm, enviado em décimos de mm)
  + pressão (psi) + hodômetro opcional, com validação.
- **Sincronização** — fila offline persistente (isolada por membership,
  `mutationId` idempotente, horário original da coleta), retry automático ao
  reconectar (NetInfo) e lista de conflitos da filial.
- **Configurações** — conta, perfil, unidade, troca de unidade e sair.

Aferições e KM sempre passam pela fila e sincronizam via
`POST /frota/readings` (o endpoint de sincronização da API), então o caminho
online e o offline são o mesmo e reenvio não duplica.

## Como rodar

Pré-requisitos: Node >= 22.13 (mesmo `engines` da raiz).

```bash
# na raiz do monorepo
npm install
cd apps/mobile
npm run assets        # gera icon/adaptive-icon/splash (PNG) a partir do SVG
npm run typecheck
npm start             # Expo Go (Android/iOS) ou development build
```

A API padrão é `https://syswork.vercel.app/api/v1`. Para apontar para outro
ambiente: `EXPO_PUBLIC_API_URL=https://.../api/v1 npm start`.

> Os PNGs de ícone/splash são gerados por `scripts/generate-assets.mjs`
> (usa o `sharp` da raiz) e ficam fora do Git/snapshot porque o push de
> snapshot só aceita arquivos UTF-8. Rode `npm run assets` antes de buildar.

## Build para as lojas (EAS)

1. Crie o projeto no Expo: `npx eas init` e substitua
   `extra.eas.projectId` em `app.json` pelo ID real.
2. Confirme os identificadores: `br.com.syswork.app`
   (iOS `bundleIdentifier` e Android `package`) — ajuste se o domínio oficial
   for outro, **antes** do primeiro envio às lojas.
3. Contas necessárias: Apple Developer Program (US$ 99/ano) e Google Play
   Console (US$ 25, taxa única), em nome da empresa.
4. Builds:
   ```bash
   npx eas build --profile preview --platform android   # APK interno p/ testar
   npx eas build --profile production --platform all    # AAB + IPA p/ loja
   npx eas submit --profile production --platform all
   ```
5. Prepare nas lojas: descrição, screenshots (aparelho real), política de
   privacidade pública, classificação etária e formulário de segurança de
   dados (Google) / privacidade (Apple).

## Limitações conhecidas / pendências de backend

1. **Sessão por cookie**: a API autentica com cookie HttpOnly `sw_session`
   (8h), desenhado para a web. O app usa o cookie jar nativo
   (`credentials: "include"`) e, quando a plataforma expõe o `Set-Cookie`,
   guarda o par no SecureStore para reenviar após reiniciar. Em plataformas
   onde o `Set-Cookie` não é legível pelo JS, a sessão pode não sobreviver ao
   fechamento do app. **Correção definitiva (recomendada antes da loja):**
   endpoint de token mobile no backend (access token curto + refresh token
   rotativo guardado no SecureStore/Keychain), revogável por aparelho.
2. **Campos de listagem defensivos**: a OpenAPI declara as linhas de frota
   como `id` + campos adicionais. O app lê os nomes observados nos contratos
   e na web (`plate`, `fire_number`/`fireNumber`, `status`, `cpk` em
   milésimos de centavo/km, `version`, etc.) com fallbacks; campos ausentes
   viram "—", nunca valor inventado. Tipar as respostas de frota em
   `packages/contracts/responses.ts` elimina essa incerteza.
3. **Conflitos**: o app lista os conflitos; corrigir/descartar continua sendo
   decisão do gestor no web (`POST /frota/conflicts/{id}/resolve`).
4. **Sem módulos futuros**: checklist, abastecimento, QR Code, Bluetooth,
   fotos e analytics não aparecem no app até existirem na API.
5. **Ícone/splash**: arte provisória gerada por código (círculo/pneu em azul
   petróleo + verde esmeralda). Substituir pela arte final da marca quando
   houver, mantendo os tamanhos gerados pelo script.

## Verificação feita na entrega

- `npm install` no app (498 pacotes) e `npx tsc --noEmit` sem erros
  (config do app e simulação do tsconfig raiz, que inclui `apps/**`).
- `npx expo config --type public` válido (SDK 58, iOS + Android).
- `npx expo export --platform android` gerou o bundle Hermes (2,1 MB).
- API ao vivo: `GET /health` 200 e `GET /me` sem sessão 401, como esperado.
- **Não** foi testado em aparelho/emulador nem com login real nesta entrega;
  isso é o próximo passo com o APK de preview.
