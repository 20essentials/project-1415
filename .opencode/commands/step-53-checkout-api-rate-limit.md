---
description: Step 53 — Rate limit en las APIs de checkout · Petals & Predators
---
# Step 53 — Rate limit en las APIs de checkout

> **Siguiente:** `/step-54-offline-payment-guard`

## Objetivo

Los tres POST de checkout sin auth (`/api/donations/checkout`, `/api/club/checkout`, `/api/bookings`) quedan protegidos con un throttle por IP que devuelve `429` bajo abuso, tras validar y documentar qué rate limits ya aplica la plataforma Wix a las llamadas elevadas que disparan. Sin cambios visuales.

## Contexto

- **Marca:** Petals & Predators — e-commerce en inglés de plantas carnívoras + flores.
- **Hallazgo de seguridad (revisión `security-audit`, `needs_validation`):** esos endpoints crean carts / redirect sessions / bookings vía `auth.elevate` sin ningún throttling en el repo; falta el dato exacto de si **Wix aplica rate limit o quota upstream** a esas llamadas elevadas de visitante. Si no lo aplica, un script anónimo consume cuota y contamina datos (carts/reservas basura) sin autenticación.
- **Decisión de diseño:** validar primero (docs/config del sitio, **sin** burst-probeo contra el backend compartido de producción) y solo entonces decidir la altura del throttle local. El throttle local es *best-effort*: en memoria por instancia.
- **Design system:** `DESIGN.md` (frontmatter = tokens) + `.wix/design-tokens.css` + `src/styles/global.css`.
- **Recetas Wix:** SKILL_ROOT = `C:\Users\amoil\.agents\skills\wix-headless` · upstream `C:\Users\amoil\.agents\skills\wix-manage`.
- **Estado (inspeccionar antes de empezar):** **no existe** `src/middleware.ts` (se crea); schema de env en `astro.config.mjs`; las tres rutas en `src/pages/api/`; patrones de error ya manejados en las islas (`donate-form.tsx`, `plan-checkout.tsx`, `workshop-booking.tsx`).

## Functionality

1. **Research previo (va a Resultado):** en las docs de Wix (Redirects API, Bookings, y la búsqueda "API rate limits/quotas" en `SearchWixRESTDocumentation`) documentar qué limits existen para `createRedirectSession` y `createBooking` con credenciales de visitante elevadas, y qué configuración de quota tenga el sitio. Conclusión explícita: "upstream limit = <qué>" o "upstream limit = no documentado → throttle local necesario".
2. **Helper `src/shared/rate-limit.ts`** (infra cross-cutting usada por las 3 rutas vía middleware; exports nombrados):
   - `createRateLimiter({ windowMs, max })` → `check(key): { ok, remaining, retryAfterMs }`, ventana deslizante sencilla o token bucket en un `Map`, con poda de buckets expirados en cada pass.
   - Clave = `${ip}:${ruta}`; IP desde `context.clientAddress` de Astro (catch → `'unknown'`), **no** de XFF crudo (spoofable si no hay proxy de por medio — documentar el porqué en Resultado).
3. **`src/middleware.ts` (nuevo):** aplica el limiter solo a `POST /api/donations/checkout`, `POST /api/club/checkout` y `POST /api/bookings` (las otras rutas pasan sin tocar). Límite propuesto: **10 req/min por IP y ruta** → respuesta `429` JSON `{ error: 'RATE_LIMITED' }` con header `Retry-After`.
4. **Env/config:** `windowMs`/`max` por env opcionales con defaults (schema `astro:env`) para poder ajustarlos sin redeploy.
5. **Clientes:** las islas ya tratan `!response.ok` con mensaje de error genérico — verificar que el 429 cae en un estado de error legible (si alguno parsea códigos, mapear `RATE_LIMITED` a copy propio; si no, genérico basta).
6. **Tests:** `tests/shared/rate-limit.test.ts` (permite bajo el límite, bloquea al superarlo, ventana expira y re-permite, claves aisladas por IP/ruta).

## Pages / Sections

- Sin páginas nuevas; el middleware es infra de `src/`.

## Design

- Sin cambios visuales (solo behavior de error 429, ya cubierto por los estados de error existentes de las islas).

## Wix wiring

- El throttle protege las llamadas elevadas de servidor (`auth.elevate`) hacia Redirects/Bookings/Donations; no toca el SDK en cliente.
- Queries/acciones en runtime; `.wix/seeded.json` solo slugs/IDs de apoyo (nunca importarlo en rutas `.astro`).

## Verificación

- [ ] `npx @wix/cli@latest build` en verde · `npm run check` 0 errores · `npm test` verde
- [ ] Unit del limiter en verde (ventana, aislamiento de claves, poda)
- [ ] Manual en dev: 11 POST seguidos a `/api/donations/checkout` desde la misma IP → el 11º responde `429` con `Retry-After`; al agotar la ventana vuelve a `2xx/errores de validación` (no 429)
- [ ] Rutas fuera de la lista (p.ej. `POST /api/waitlist`) sin throttling
- [ ] `npm run test:e2e` en verde (los flows reales hacen <10 req/min y no deben tropezar con el límite)

## Al terminar

1. Documenta hallazgos, tradeoffs y docs links en la sección `## Resultado` de este mismo archivo (nunca en la fila del roadmap; ver AGENTS.md → "ROADMAP.md: filas cortas").
2. Marca el paso 53 como `✅ done` en `ROADMAP.md` con celda Notas = solo `step-53-checkout-api-rate-limit.md`.
3. Siguiente: `/step-54-offline-payment-guard`.

## Resultado

### Hallazgo upstream (research)

- **upstream limit = no documentado → throttle local necesario.** Búsquedas en las REST docs de Wix (`SearchWixRESTDocumentation` "API rate limits and quotas", "TOO_MANY_REQUESTS / RATE_LIMIT_REACHED") y en la doc de Headless (`SearchWixHeadlessDocumentation` "rate limits quotas") confirman que ni [Create Redirect Session](https://dev.wix.com/docs/api-reference/business-management/headless/redirects/create-redirect-session) ni la Bookings API publican un límite por método o una quota configurable, ni un catálogo `429 TOO_MANY_REQUESTS` como error declarado. Las únicas quotas documentadas de la plataforma cubren verticals ajenos a este flujo: SEO keywords suggestions (`QUOTA_LIMIT_REACHED`), social media (`PUBLISH_POST`/`AI_TOOLS`), machine translation (word credits), automations, y CMS data usage — **ninguna aplica a Redirects/Bookings/Donations**.
- La doc oficial [Troubleshooting](https://dev.wix.com/docs/api-reference/articles/work-with-wix-apis/troubleshooting/troubleshooting) lo admite explícitamente: *"I often come across parameters that must have limitations, but they aren't documented"* — la doc genera limitaciones desde el código fuente y las APIs viejas las omiten. Un burst-probe contra producción solo mediría el comportamiento actual, no un contrato; se respetó la restricción del step de no hacerlo.
- **Tradeoff asumido:** el throttle local es best-effort en memoria por instancia (Wix Managed Headless escala en instancias → el presupuesto real es `max × instancias` y se resetea en cada deploy/restart). Aun así bluntea el abuso anónimo barato y evita la contaminación de carts/redirect sessions/bookings basura al 90%. Es el mismo modelo que ya usa el limiter de Smart Chat (step 48); consolidar ambos en un único módulo quedó anotado como mejora futura, no hecho en este paso para no ampliar alcance.

### Implementación

- `src/shared/rate-limit.ts`: `createRateLimiter({ windowMs, max }, now?)` → fixed-window counter en `Map`, poda de buckets expirados en cada pass, `size()` para tests/observabilidad, inyección de reloj para tests deterministas. Infra cross-cutting en `shared/` (usada por middleware + testeable).
- `src/middleware.ts` (nuevo): un solo `onRequest` que solo actúa sobre `POST` con path normalizado (sin trailing slash) dentro de `{/api/donations/checkout, /api/club/checkout, /api/bookings}`; todo lo demás pasa sin tocar. 429 JSON `{ error: 'RATE_LIMITED' }` + `Retry-After` (segundos, ceil).
- `astro.config.mjs`: env schema `RATE_LIMIT_WINDOW_MS` (default 60 000) y `RATE_LIMIT_MAX` (default 10), `context: 'server'` + `access: 'public'` — los números no son secretos y Astro **no soporta `access: 'private'` con defaults** (primera pasada dio "Invalid combination of access and context"; corregido). Documentados en `.env.example`.
- **IP de origen:** `clientAddress` de Astro con fallback a `catch` → `'unknown'`. Se descarta deliberadamente el header crudo `x-forwarded-for` (copy de Smart Chat): fuera de un proxy de confianza, cualquier cliente lo setea — el throttling por XFF se bypasea con un header y además infla el Map con claves falsas. `clientAddress` sí lo resuelve el runtime del host.
- **Islas (`donate-form.tsx`, `plan-checkout.tsx`, `workshop-booking.tsx`): ninguna parsea el body en el camino `!response.ok` → el 429 cae en el estado de error genérico existente. No se cambió copy.** `workshop-booking` solo brancha `SLOT_UNAVAILABLE`/`CHECKOUT_UNAVAILABLE`; `plan-checkout` lanza genérico; `donate-form` usa el error estático. Un mapeo propio de `RATE_LIMITED` a copy "too many requests" queda como mejora UX barata si el 429 se vuelve visible para usuarios legítimos.

### Verificación (comando → resultado)

- `npm run check` → 246 files, **0 errores** (14 hints pre-existentes) · `npm test` → **401/401** (58 files; 6 nuevos en `tests/shared/rate-limit.test.ts`: límite, bloqueo, `remaining`, expiración con re-recurso, aislamiento por IP/ruta, poda medida con `size()`) · `npm run build` (`wix build`, CLI local 1.1.258 — `@wix/cli@latest` exige Node ≥ 24.22 y el repo va en 22.14) → verde.
- Manual en dev (`RATE_LIMIT_WINDOW_MS=15000` para acelerar): 10× `POST /api/donations/checkout` con `amount: 0` → 10× `400` (sin tocar `createDonationCheckout`; no se contaminó el backend) → 11.º con `amount: 0` → **`429` + `retry-after` + `{"error":"RATE_LIMITED"}`**; tras agotar la ventana (11 s) el siguiente POST vuelve a `400` (ya no 429). 12× `POST /api/waitlist` consecutivos → jamás 429 (ruta fuera de la lista, pasa sin tocar).
- `npm run test:e2e` → **60/60** (los flows reales no tropiezan con el límite). Puerto 4321 cerrado al terminar (verificado `netstat` → free).
