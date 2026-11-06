---
description: Step 54 — Guard de pago offline vs configuración del servicio · Petals & Predators
---
# Step 54 — Guard de pago offline vs configuración del servicio

> **Siguiente:** `/generate-next-steps`

## Objetivo

Un taller **solo** se puede reservar como `offline` (CONFIRMED sin pago) si su servicio tiene `payment.options.inPerson: true` en Wix; el cliente y la UI pierden la capacidad de forzar pago en sitio contra servicios online-only. Los 4 servicios actuales (`online:true, inPerson:true`) no cambian de comportamiento.

## Contexto

- **Marca:** Petals & Predators — e-commerce en inglés de plantas carnívoras + flores.
- **Hallazgo de seguridad (revisión `security-audit`, contingente a configuración):**
  - `src/pages/api/bookings.ts:73` acepta `payment: 'offline'` de cualquier cliente sin chequear la config del servicio, y `src/features/workshops/bookings.ts:274` crea el booking directamente en `status: CONFIRMED` → reserva confirmada sin pago.
  - El repo **nunca** lee `service.payment.options`; verificado por API query (QueryServices): hoy los 4 servicios tienen `online:true, inPerson:true` → **no hay violación actual** (pagar en persona es intended). El riesgo aparece en cuanto un servicio pase a online-only.
  - Comportamiento de Wix al recibir `selectedPaymentOption: OFFLINE` para un servicio con `inPerson: false` = **needs_validation** → se resuelve en este paso con probe documentado.
  - El fallback automático a offline ante errores de checkout (`src/features/workshops/workshop-booking.tsx:267-274`) hereda el mismo problema, y `src/pages/services/[slug].astro:181` hardcodea `allowOnlinePayment={true}` ignorando la config real.
- **Design system:** `DESIGN.md` (frontmatter = tokens) + `.wix/design-tokens.css` + `src/styles/global.css`.
- **Recetas Wix:** SKILL_ROOT = `C:\Users\amoil\.agents\skills\wix-headless` · upstream `C:\Users\amoil\.agents\skills\wix-manage`.
- **Estado (inspeccionar antes de empezar):** `src/features/workshops/bookings.ts` (tipo `Workshop`, `listWorkshop`, `createWorkshopBooking`, códigos de error), `src/pages/api/bookings.ts` (`ERROR_STATUS`), `src/features/workshops/workshop-booking.tsx` (props `allowOnlinePayment`, rama fallback), `src/pages/services/[slug].astro` (~181), `tests/features/workshops/bookings.test.ts`, `tests/e2e/bookings.spec.ts`.

## Functionality

1. **Probe Wix (va a Resultado):** en el sitio dev, crear un servicio temporal con `payment.options = { online: true, inPerson: false }` (Services V2 Create API), intentar `createBooking` elevado con `selectedPaymentOption: 'OFFLINE'` y registrar si lo rechaza o lo acepta; **borrar el servicio** al final (Delete Service). Conclusión explícita en Resultado: si Wix lo rechaza, el repo tiene doble barrera; si lo acepta, este guard es **el único** control.
2. **`src/features/workshops/bookings.ts`:**
   - Tipo `Workshop` gana `paymentOptions: { online: boolean; inPerson: boolean }`, mapeado en `listWorkshop` desde `service.payment.options` (`?? false` si falta → fail-safe offline bloqueado).
   - Nuevo código `PAYMENT_REQUIRED` en `WorkshopBookingCode`.
   - Guard en `createWorkshopBooking`, **después** de resolver el workshop y **antes** de crear el booking: `paymentOption === 'OFFLINE' && !workshop.paymentOptions.inPerson` → `throw WorkshopBookingError('PAYMENT_REQUIRED', ...)`.
3. **`src/pages/api/bookings.ts`:** `PAYMENT_REQUIRED` → `409` en `ERROR_STATUS` y mapeo en el catch.
4. **`src/features/workshops/workshop-booking.tsx`:**
   - Nueva prop `allowOfflinePayment` (default `false`): la rama fallback de `CHECKOUT_UNAVAILABLE` (~267-274) solo hace `setPaymentMode("offline")` si `allowOfflinePayment`; si no, mensaje de error nuevo `offlineUnavailable` en `DEFAULT_LABELS`.
   - Manejar `data.error === 'PAYMENT_REQUIRED'` → mismo mensaje, estado de error.
   - El modo inicial sigue con `allowOnlinePayment` (ya existente).
5. **`src/pages/services/[slug].astro`:** reemplazar `allowOnlinePayment={true}` hardcodeado por los valores reales del workshop (`workshop.paymentOptions.online` / `.inPerson`).
6. **Copy:** clave nueva (p.ej. `services.payment.offline-unavailable`) en `src/translations.json` en **en/es/it**, siguiendo el patrón de `services.payment.*` existente.
7. **Tests:** extender `tests/features/workshops/bookings.test.ts` — workshop `inPerson:false` + OFFLINE → `PAYMENT_REQUIRED` y **no** llama a `createBooking`; `inPerson:true` + OFFLINE → pasa; ONLINE → pasa.

## Pages / Sections

- `src/pages/services/[slug].astro` — props de pago reales hacia la isla (sin cambio visual hoy: todos los servicios permiten ambos modos).

## Design

- Sin cambios visuales con la config actual; el único UI nuevo es el mensaje de error `offlineUnavailable` (estado de error existente, `role="alert"`), tokens sin tocar.

## Wix wiring

- Datos de `payment.options` via QueryServices en runtime (`service.payment.options` es campo declarado del filtro/respuesta).
- Probe documentado usa Services V2 Create/Delete sobre el sitio dev; nada de producción ni de terceros.

## Verificación

- [x] `npx @wix/cli@latest build` en verde (`astro build` Complete) · `npm run check` 0 errores · `npm test` verde (58 files / 405 tests)
- [x] `npm run test:e2e` en verde (60/60, bookings spec sin regression)
- [x] Unit: guard `PAYMENT_REQUIRED` con `inPerson:false` (no llama a `createBooking`), sin config (fail-safe), `inPerson:true` + OFFLINE pasa, ONLINE pasa
- [x] Probe documentado en `## Resultado` (Wix **acepta** → el guard es el único control; servicio temporal borrado)
- [x] Query de control: los 4 servicios siguen `online:true, inPerson:true`; E2E bookings (online + fallback offline via stub) en verde

## Resultado

### Probe Wix: Wix **acepta** OFFLINE para servicios online-only → el guard del repo es el único control

Chian sobre `siteId c6608ff9-…` (sitio dev), auth elevada de sitio:

1. **Control:** QueryServices confirma los 4 servicios con `online:true, inPerson:true` — sin violación actual.
2. **Create Service** (`POST https://www.wixapis.com/_api/bookings/v2/services`) con un servicio APPOINTMENT temporal `hidden:true`, payment FIXED y `options: { online: true, inPerson: false }` → **200 OK**. Wix acepta crear servicios online-only vía API (docs obligan "at least one of inPerson or online must be true").
3. **createBooking** (`POST https://www.wixapis.com/_api/bookings-service/v2/bookings`) con `selectedPaymentOption: 'OFFLINE'`, `status: 'CONFIRMED'` contra el servicio online-only:
   - Slot fabricado sin skip → 428 `SLOT_NOT_AVAILABLE` ( valida disponibilidad antes de llegar al chequeo de pago; inconclusivo).
   - Con `flowControlSettings.skipAvailabilityValidation: true` + `resource` en el slot → **200 OK: booking CONFIRMED con OFFLINE** contra `inPerson:false`. **Wix no rechaza OFFLINE elevado.** Un identity con permisos de gestión (el backend del repo) puede confirmar reservas sin pago aunque el servicio sea online-only.
   - Nota schema: el campo `selectedPaymentOption` declara "Must be one of the payment options offered by the service, **unless `skipSelectedPaymentOptionValidation` is true**" (`BOOKINGS.MANAGE_PAYMENTS`) — o sea, la validación existe para calleres de customer pero existe un skip explícito para identidades con permiso. El guard del repo cierra el hueco para nuestra propia API.
4. **Limpieza:** servicio temporal borrado (Delete Service 200). ⚠️ **Queda un booking huérfano** `f4b2e892-898f-4c0a-8987-4eefb2a1d0f6` (CONFIRMED, OFFLINE) del probe: no se puede cancelar por API (428 `BOOKING_POLICY_VIOLATION`, snapshot de policy del servicio; declined tampoco porque no es PENDING) y tras borrar el servicio quedó sin entidad. Es invisible para visitantes (servicio borrado) pero puede verse en el calendario del dashboard — borrarlo a mano si molesta.

**Conclusión:** con la identidad elevada del backend, Wix **acepta** OFFLINE contra servicios online-only (y además permite `skipSelectedPaymentOptionValidation`). Este guard (`PAYMENT_REQUIRED`) es **el único** control efectivo del repo contra reservas confirmadas sin pago en servicios mal configurados. Se mantiene la doble explicación del fail-safe: config faltante/`undefined` → `inPerson:false` → OFFLINE bloqueado.

### Implementación

- `src/features/workshops/bookings.ts` — `Workshop.paymentOptions` mapeado de `service.payment.options` (fail-closed); guard PAYMENT_REQUIRED justo tras resolver el workshop y antes de crear el booking; nuevo `WorkshopBookingCode`.
- `src/pages/api/bookings.ts` — `ERROR_STATUS.PAYMENT_REQUIRED = 409`; el catch existente lo mapea.
- `src/features/workshops/workshop-booking.tsx` — `allowOfflinePayment` (default `false`): el fallback de `CHECKOUT_UNAVAILABLE` solo baja a offline si la prop lo permite; `PAYMENT_REQUIRED` desemboca en `submitState:'error'` + mensaje `offlineUnavailable` (`role="alert"`, reemplaza `formError` en ese estado, un solo alert a la vez).
- `src/pages/services/[slug].astro` — `allowOnlinePayment={workshop.paymentOptions.online}` / `allowOfflinePayment={workshop.paymentOptions.inPerson}` (sin hardcode).
- Copy: `services.payment.offline-unavailable` en `src/translations.json` (en) + `.wix/multilingual/translations/{es,it}.json` (es/it).
- Tests: `tests/features/workshops/bookings.test.ts` — 4 tests nuevos (reject inPerson:false sin crear booking; fail-safe sin config; inPerson:true OFFLINE CONFIRMED; ONLINE pasa aunque inPerson:false).

### Tradeoffs

- El guard solo cubre OFFLINE (el riesgo auditado). Un servicio `online:false` con intento ONLINE no tiene guard simétrico — hoy `createWorkshopCheckout` fallaría y el fallback a offline también estaría bloqueado (`inPerson:false`?) → error visible; si algún servicio llega a in-person-only, revisar ese lado.
- `paymentOptions` se calcula en runtime por QueryServices en cada render — si un servicio cambia su config, la isla hereda el cambio sin redeploy (deseado).
- El fallback CHECKOUT_UNAVAILABLE→offline ahora respeta `allowOfflinePayment`; con todos los servicios actuales aceptando ambos, el flujo E2E existente no cambia.
- El precio dev en el probe (`EUR 1.00`) nunca llegó a checkout; no se creó orden eCommerce.

### Verificación ejecutada (comando → resultado)

- `npx astro build` → Complete (server built).
- `npm run check` → 0 errores / 0 warnings.
- `npm test` → 58 files / 405 tests passed.
- `npm run test:e2e` → 60/60 passed (bookings spec incluido); puerto 4321 liberado tras correr.
- Probe REST (ExecuteWixAPI) → secuencias documentadas arriba; servicios de producción intactos (re-query final: 4 servicios, todos `inPerson:true`).

### Docs

- Create Service: https://dev.wix.com/docs/api-reference/business-solutions/bookings/services/services-v2/create-service (regla de payment.options).
- Create Booking: https://dev.wix.com/docs/api-reference/business-solutions/bookings/bookings/bookings-writer-v2/create-booking (`selectedPaymentOption` + `skipSelectedPaymentOptionValidation`).
- Cancel Booking: https://dev.wix.com/docs/api-reference/business-solutions/bookings/bookings/bookings-writer-v2/cancel-booking (por el huérfano).
- Marcado desde la lección del audit: no confiar only de la barrera de Wix para identidades elevadas — siempre fail-closed en el repo.

## Al terminar

1. Documenta hallazgos, tradeoffs y docs links en la sección `## Resultado` de este mismo archivo (nunca en la fila del roadmap; ver AGENTS.md → "ROADMAP.md: filas cortas").
2. Marca el paso 54 como `✅ done` en `ROADMAP.md` con celda Notas = solo `step-54-offline-payment-guard.md`.
3. Siguiente: `/generate-next-steps`.
