---
description: Commitea y pushea a origin/main; el CI valida y publica en Wix
---

Commitea todo el trabajo pendiente y haz `git push origin main`. **No ejecutes tests, build ni release en local**: `.github/workflows/ci.yml` corre `check`, unit, E2E y build en GitHub Actions, y publica en Wix (`npx @wix/cli release`) solo si todo pasa en un push a `main`.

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

## Fase 2 — Push y CI

6. `git fetch origin`. Si `main` está adelantada respecto a `origin/main`, haz `git push origin main`.
7. Si el push es rechazado (remoto adelantado), NO hagas force-push: avisa y pregunta cómo proceder (pull/rebase).
8. Espera el run de CI del commit pusheado (`gh run list --branch main --limit 1 --json databaseId,headSha,status,conclusion`, luego `gh run watch <databaseId>`) y confirma que `check`, unit, E2E y build están en verde. El release corre solo en push a `main`; si un test falla, el release no se ejecuta.
9. Si el CI falla, revisa `gh run view <databaseId> --log-failed`, arregla la causa y crea un commit nuevo. No publiques ni fuerces nada en local.

## Nota E2E

Playwright levanta `npx wix dev` a través de `scripts/dev-pty.mjs` (PTY), no `npm run dev` directo: la UI de Ink de `wix dev` necesita TTY y en CI no interactivo crashea, y todos los tests dan `ERR_CONNECTION_REFUSED`. Si diagnosticas E2E en local, usa `CI=true npm run test:e2e` para que Playwright arranque su propio server y cierra el 4321 al terminar.

Al terminar, muestra: hashes de los commits creados (uno por línea), hash del último commit pusheado, estado de la rama, URL y resultado del run de CI. Si el release pasó, incluye la URL publicada (`https://petals-d960960gm-0609.wix-site-host.com`) y el dashboard (`https://manage.wix.com/dashboard/<SITE_ID>`, con el `siteId` de `wix.config.json`).
