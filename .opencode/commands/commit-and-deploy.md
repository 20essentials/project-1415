---
description: Commitea, valida, publica en Wix y pushea a origin/main
---

Commitea todo el trabajo pendiente, valida en local, publica en Wix y haz `git push origin main`. En este repo **no hay workflow de CI**: ejecuta `npm run check`, `npm test` y el release aquí; no los delegues.

## Fase 1 — Commits

1. `git status` + `git diff` (staged y unstaged) + `git log --oneline -10` para entender qué cambió y el estilo vigente.
2. Ignora archivos con contenido sensible (`.env`, keys, tokens, `.opencode/opencode.json`). Si aparecen, ni los stagees: avisa de una vez y detente.
3. Si hay trabajo ya staged, commítalo primero tal cual está.
4. Agrupa el resto en **commits lógicos** por unidad de cambio (feature, bugfix, refactor…). Cada commit debe poder compilarse/funcionar por sí solo. Los archivos sueltos que apuntan al mismo cambio van juntos; no hagas un commit gigante con todo.
5. Stagea los archivos de cada grupo, revisa `git diff --cached` y commitea uno por uno, sin atajos y sin mezclar pasos.

### Estilo de los mensajes (Conventional Commits)

Formato: `type(scope): descripción`

- `type` uno de: `feat`, `fix`, `perf`, `refactor`, `test`, `docs`, `chore`, `ci`, `build`, `style`.
- `scope` (opcional) = el área tocada, kebab-case corto y en singular: `cart`, `events`, `donations`, `dining`, `blog`, `nav`, `analytics`. Sin scope si es global (`chore: update dependencies`).
- Descripción: **inglés**, lowercase, imperativo de positiva ("add", "avoid", "align", "fix"), sin punto final, ≤ 72 caracteres.
- Si el cambio toca varios scopes para una misma unidad (p. ej. feat + su test), un solo commit: `feat(cart): add quantity stepper to cart line items` — los tests van dentro del mismo commit, no separados.
- Preferir 1 commit cohesivo por unidad antes que 5 commits granulares del mismo cambio.

### Cuerpo del commit (opcional)

Solo cuando el commit no se explica en una línea: línea en blanco tras el subject, wrapped ~72 cols, explica el **por qué** (gotcha de API, decisión de diseño), no el qué. Nunca narres la acción ("esto cambia el archivo X").

### Reglas duras de commits

- Nada de `git commit -i`, force-push, ni enmendar commits fallidos: si un hook rechaza, arregla y crea un commit nuevo.
- Antes de commitear revisa el diff efectivo que vas a stageear (`git diff --cached`): no commitees archivos ajenos al grupo ni touches accidentales (`package-lock.json` por `patch-package` solo entra si el grupo toca deps).
- NO commitear nunca: `.wix/`, `.tmp/`, `node_modules/`, `.env`, `.opencode/opencode.json`, nada en `.gitignore`.

## Fase 2 — Validación local

6. Ejecuta en orden `npm run check`, `npm test` y `npm run build`. Si algo falla, detente: arregla y crea un commit nuevo; no sigas al release ni al push.
7. No corras E2E salvo que el cambio toque rutas o navegación; si lo haces, usa `npm run test:e2e` y reporta los fallos antes de publicar.

## Fase 3 — Release en Wix

8. Publica con `CI=1 npx wix release`. El CLI instalado **no tiene `wix deploy`**: no lo intentes. Captura la línea `Site published on <url>`.
9. Verifica el sitio publicado: `curl -sS -o /dev/null -w "%{http_code}" <url>/`, `<url>/es` y `<url>/it` deben dar `200`.
10. Cierra siempre el puerto 4321: mata el proceso que escucha y confirma que responde `000` o no responde.
11. Obtén el `siteId` de `wix.config.json` y ten listo el dashboard `https://manage.wix.com/dashboard/<SITE_ID>`.

## Fase 4 — Push a origin/main

12. `git fetch origin` y, si `main` está adelantada respecto a `origin/main`, haz `git push origin main`. No hagas push antes de que el release haya terminado bien.
13. Si el push es rechazado (remoto adelantado), NO hagas force-push: avisa y pregunta cómo proceder (pull/rebase).

Al terminar, muestra: hashes de los commits creados (uno por línea), hash del último commit pusheado, estado de la rama, URL publicada y link del dashboard.
