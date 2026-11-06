---
description: Step 52 — Booking confirmation con URL firmada (HMAC) · Petals & Predators
---
# Step 52 — Booking confirmation con URL firmada (HMAC)

> **Siguiente:** `/step-53-checkout-api-rate-limit`

## Objetivo

`/booking-confirmation` solo consulta y pinta una reserva cuando la URL lleva una **firma HMAC emitida por el servidor**; el GUID de la reserva deja de ser suficiente para leer `status`/`paymentStatus` de terceros y el parámetro `?status=` deja de poder pintar recibos falsos. Sin cambios visuales.

## Contexto

- **Marca:** Petals & Predators — e-commerce en inglés de plantas carnívoras + flores.
- **Hallazgo de seguridad (revisión `security-audit`, severidad `low` — confirmado):**
  - `src/pages/booking-confirmation.astro:8-15` lee `?id=` de la query y llama `getWorkshopBookingState` (`src/features/workshops/bookings.ts:324`) con `auth.elevate` y filtro solo `id.$eq` → **sin ownership check**: cualquier visitante sin sesión lee `status`/`paymentStatus` de cualquier reserva si conoce su GUID. Mitigación parcial actual: GUID imposible de adivinar + `noindex` + links internos → daño acotado = low.
  - `booking-confirmation.astro:18-19` acepta `?status=CONFIRMED` sin firma → recibo falso en el dominio real (informational, se cierra gratis con este gate).
- **Fix mínimo (smallest effective source fix):** HMAC-SHA256 sobre `id|service|start|end` con secreto server-side, verificado en la página **antes** de cualquier query elevada o render; sin firma válida → estado "missing" existente (no se consulta nada).
- **Design system:** `DESIGN.md` (frontmatter = tokens) + `.wix/design-tokens.css` + `src/styles/global.css`.
- **Recetas Wix:** SKILL_ROOT = `C:\Users\amoil\.agents\skills\wix-headless` · upstream `C:\Users\amoil\.agents\skills\wix-manage`.
- **Estado (inspeccionar antes de empezar):** `src/pages/api/bookings.ts` (paths offline/online y `thankYouPageUrl` ~línea 92), `src/features/workshops/workshop-booking.tsx` (armado de URL de confirmación ~líneas 284-291 y tipo `BookingResponse`), `src/pages/booking-confirmation.astro`, schema de env en `astro.config.mjs` (`envField`), `tests/e2e/bookings.spec.ts` (mock de `/api/bookings`).

## Functionality

1. **Env:** añadir `BOOKING_CONFIRM_SECRET` al schema de env de `astro.config.mjs` (`envField.string({ context: 'server', access: 'secret' })`, **no optional**), entrada en `.env.example`, valor de dev en `.env.local`, y prod siguiendo el mecanismo de secrets server-side ya usado en step-34 (inspeccionar cómo quedó y replicar).
2. **Feature `src/features/workshops/confirmation-url.ts`** (exports nombrados, sin `astro:env` en el módulo — funciones puras para que tests y Playwright puedan importarlas):
   - `signBookingConfirmation(input: { id; service?; start?; end? }, secret): string` → query string firmada (`id|service|start|end` como payload canónico).
   - `verifyBookingConfirmation(params: URLSearchParams, secret): boolean` → recomputa y compara con `crypto.timingSafeEqual` (compare seguro).
   - Env access **solo** en route/página: wrapper fino que importa el secret y llama a las puras (así `tests/e2e` puede firmar con el mismo secret sin tocar `astro:env`).
   - Backend: `node:crypto` `createHmac`. Si el runtime de hosting no expone Node builtins, caer a Web Crypto `crypto.subtle` (verify async — el frontmatter de Astro puede `await`); documentar en Resultado cuál quedó.
3. **`src/pages/api/bookings.ts`:** ambos paths de éxito devuelven `confirmationUrl` (path localizado con `localeUrl` + `language`, ya usado en la línea ~91) con la firma; el path online además usa esa misma URL firmada como `thankYouPageUrl` (línea ~92).
4. **`src/features/workshops/workshop-booking.tsx`:** reemplazar el armado manual de params (~284-291) por `window.location.assign(data.confirmationUrl)`; el tipo `BookingResponse` pasa a exigir `confirmationUrl?.string`.
5. **`src/pages/booking-confirmation.astro`:**
   - Verificar `sig` **antes** de todo (import de la feature); inválida/ausente → render del estado "missing" actual, **sin** llamar a `getWorkshopBookingState`.
   - Eliminar el fallback `?status=` (líneas 18-19): `status`/`paymentStatus` solo vienen del booking resuelto.
   - `hasBooking` exige firma válida + los params.
6. **Tests:** `tests/features/workshops/confirmation-url.test.ts` (roundtrip OK, id/param alterado → false, sin sig → false, payload distinto orden → false).
7. **E2E:** actualizar el mock de `/api/bookings` en `tests/e2e/bookings.spec.ts` para que devuelva `confirmationUrl` **firmada con el secret de test** (el spec corre en Node: `process.loadEnvFile('.env.local')` + importar la función pura para firmar). Cualquier spec que construya URLs de confirmación a mano debe firmarlas igual.

## Pages / Sections

- `src/pages/booking-confirmation.astro` — receipt de reserva; ahora gated por firma (mismo look).

## Design

- Sin cambios visuales: mismos tokens (`paper`/`ink`/`paper-warm`/`rule`/`accent`), mismas clases; solo cambia el gate de datos.

## Wix wiring

- `getWorkshopBookingState` (elevated query) solo se ejecuta con firma válida.
- `thankYouPageUrl` firmada en el redirect session de Wix (los allowed redirect domains ya validan el dominio — docs Redirects).

## Verificación

- [x] `npx @wix/cli@latest build` en verde · `npm run check` 0 errores · `npm test` verde
- [x] `npm run test:e2e` en verde (bookings spec actualizado con `confirmationUrl` firmada)
- [x] Manual: abrir `/booking-confirmation?id=<id-real>&service=x&start=x&end=x` **sin** `sig` → estado "missing" y **0 queries** a extended-bookings (log del route); con sig emitida por el flujo real → pinta estado
- [x] `?status=CONFIRMED` sin firma ya no pinta "Payment confirmed"

## Al terminar

1. Documenta hallazgos, tradeoffs y docs links en la sección `## Resultado` de este mismo archivo (nunca en la fila del roadmap; ver AGENTS.md → "ROADMAP.md: filas cortas").
2. Marca el paso 52 como `✅ done` en `ROADMAP.md` con celda Notas = solo `step-52-booking-confirmation-signed-url.md`.
3. Siguiente: `/step-53-checkout-api-rate-limit`.

## Resultado

### Gate: HMAC-SHA256 verificado antes de cualquier query elevada

- **Módulo puro** `src/features/workshops/confirmation-url.ts` (sin `astro:env`, exporta
  `signBookingConfirmation` / `verifyBookingConfirmation`): payload canónico
  `id|service|start|end` (orden fijo, unido con `|`), HMAC-SHA256 en hex. `verify`
  reconstruye el payload desde el `URLSearchParams` —el orden de los params en la URL es
  irrelevante— y compara con `crypto.timingSafeEqual` (con chequeo previo de igualdad de
  longitud, porque `timingSafeEqual` lanza si difieren). Sin `id` o sin `sig` → `false`.
- **Wrapper con secret** `src/features/workshops/confirmation-url-server.ts`: único punto
  que importa `astro:env/server` y delega en las funciones puras
  (`signBookingConfirmationUrl` / `verifyBookingConfirmationUrl`). Unit tests y Playwright
  importan el módulo puro y pasan el secret a mano, sin tocar `astro:env`.
- **Runtime: quedó `node:crypto` (no hizo falta el fallback a Web Crypto).** Evidencia del
  bundle de hosting (`npx @wix/cli build` → `dist/_worker.js/`): el chunk
  `confirmation-url-server_*.mjs` lleva `import { createHmac, timingSafeEqual } from
  'node:crypto'` sin shim, y el worker ya depende de Node builtins en producción
  (`_astro-internal_middleware.mjs` importa `node:async_hooks` y `index.mjs` lo carga en
  cada request), además de leer secrets con el mismo mecanismo que `WIX_CLIENT_SECRET`.
- **Env**: `BOOKING_CONFIRM_SECRET` en el schema de `astro.config.mjs`
  (`envField.string({ context:'server', access:'secret' })`, **no optional**) + placeholder
  en `.env.example` + valor dev en `.env.local`. En runtime el worker lo resuelve con
  `_internalGetSecret('BOOKING_CONFIRM_SECRET')` (lee `process.env`, inyectado por Wix),
  igual que el resto de secrets. **Prod**: ejecutado
  `npx @wix/cli env set --key=BOOKING_CONFIRM_SECRET --value=<hex aleatorio>` (exit 0);
  `ci.yml` ya hace `wix env pull` antes del build, así que CI lo recibe sin tocar el
  workflow — sin ese paso el schema no-optional rompería el build de CI.

### Cambios de superficie

- `src/pages/api/bookings.ts`: helper `confirmationPath()` (`localeUrl('/booking-confirmation',
  language)` + query firmada). Ambos paths de éxito devuelven `confirmationUrl`; el path
  online la reutiliza como `thankYouPageUrl` (antes se armaba a mano, sin firma).
- `src/features/workshops/workshop-booking.tsx`: el redirect manual de params (~284-291) se
  reemplaza por `window.location.assign(data.confirmationUrl)` (si falta →
  `MISSING_CONFIRMATION_URL` y estado de error del form); `BookingResponse` gana
  `confirmationUrl?: string`. Se eliminó el prop `confirmationBase` (y su pase en
  `services/[slug].astro`): ya no hay URL de confirmación armada en el cliente.
- `src/pages/booking-confirmation.astro`: `verifyBookingConfirmationUrl` corre **antes** que
  todo; `hasBooking` exige firma válida + los 4 params, y `getWorkshopBookingState` solo se
  llama dentro de ese branch. Fuera el fallback `?status=` (líneas 18-19) y también los
  alias `bookingId`/`bookingNumber`/`startDate`/`endDate`: no pueden venir firmados, así
  que eran ruido muerto. `status`/`paymentStatus` salen únicamente del booking resuelto.
- Log de auditoría `console.log('[booking-confirmation] signature ok, resolving booking
  state')` justo antes de la query elevada: es lo que permite verificar "0 queries" a mano
  (ausencia de la línea ⇒ no se consultó nada).

### Verificación (qué y cómo)

- `npm run check` → **0 errors** (243 archivos). `npm test` → **395 tests / 57 files verdes**
  (8 nuevos en `tests/features/workshops/confirmation-url.test.ts`: roundtrip, params en
  orden distinto, id/ service alterados, sin `sig`, sin `id`, payload firmado en otro orden,
  otro secret).
- `npx @wix/cli build` → verde (`Server built in 78.50s`).
- `npm run test:e2e` → **60/60 en las 3 últimas corridas seguidas**; el bookings spec firma
  con `process.loadEnvFile('.env.local')` + `signBookingConfirmation`.
- Manual (script Playwright contra `astro dev`, guardado en `.tmp/verify52.mjs`):
  - `?id=…&service=…&start=…&end=…&status=CONFIRMED` **sin** `sig` → heading
    **"No booking found"**, sin "Payment confirmed", y **una sola** línea
    `signature ok, resolving booking state` en todo el log del server (la de la URL con
    firma) ⇒ **0 queries** en la request sin firma.
  - Misma URL **con** `sig` emitida con el secret → heading **"You’re booked."**.
  - Screenshots para revisión: `.tmp/52-unsigned.png` y `.tmp/52-signed.png` (mismo look de
    siempre; no hay cambios visuales).

### Hallazgos / tradeoffs

- **Flake de E2E observado y descartado (documentado con honestidad):** las 3 primeras
  corridas de la sesión fallaron 1 test de locale `es` (`i18n.spec` una vez, `blog.spec`
  dos): la página `/es/*` renderizaba la copia en español pero los `href` del header sin
  prefijo `/es`. Pasó al correr esos specs aislados, en el baseline del árbol limpio
  (`git stash` → 2/2 corridas 60/60) y en las 3 corridas posteriores con el cambio
  (3/3 60/60). No se reprodujo ni con 80 requests concurrentes a `/es/blog` ni en el
  warmup del dev server; en esa ventana el server loggeaba errores externos de Wix
  (`SEO tags service config 404`). Cero archivos en común con este diff → se atribuye a
  resolución de locale dependiente de config externa de Wix, no a este paso.
- **Preexistente, fuera de alcance:** `getWorkshopBookingState` loggea
  `INVALID_FILTER` de extended-bookings cuando el id no es un GUID (los stubs de E2E usan
  `e2e-booking-2`); con GUIDs reales la query responde normal (verificado en el manual).
- **Tradeoff firma por URL vs ownership:** la firma cubre `id|service|start|end`, así que un
  enlace firmado deja de ser válidos si se altera cualquier campo; no caduca (no lleva
  timestamp) — aceptado: el GUID + la firma solo se emiten en los flujos propios y el
  contenido es estado de la reserva, no PII. Si algún día se quiere expiración, añadir un
  `exp` al payload canónico.
- El secreto de prod quedó seteado en Wix (no está en el repo); `.env.local` sigue gitignored.

**Docs:** [Manage environment variables](https://dev.wix.com/docs/go-headless/wix-managed-headless/project-development/environment-variables/manage-environment-variables) · [Env vars overview](https://dev.wix.com/docs/go-headless/wix-managed-headless/development/environment-variables/about-environment-variables-in-the-cli) · [Elevate API call permissions](https://dev.wix.com/docs/go-headless/wix-managed-headless/authentication/elevate-api-call-permissions) · [Redirects (Wix)](https://dev.wix.com/docs/api-reference/business-management/seo/redirects) · [node:crypto createHmac / timingSafeEqual](https://nodejs.org/api/crypto.html)
