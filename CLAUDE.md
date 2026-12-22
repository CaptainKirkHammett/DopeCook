# CLAUDE.md — Family Recipe Book

Read `SPEC.md` for the full product spec. This file covers how to work in the repo.

## About the owner
- kir: Python background, works in analytics (Power BI, SQL). Comfortable with SQL; newer to JavaScript and Azure.
- Codes mostly **from a phone** with Claude Code. Keep changes small, explain briefly what changed and why, and prefer one focused commit per task.
- There is no way to click around a local browser from the phone: verify with tests and by reasoning, and say clearly what kir should check on the live site after deploy.

## Stack
- Frontend: plain HTML/CSS/JS ES modules in `/src`. **No build step, no framework, no bundler.**
- API: Azure Functions (Node.js 20, v4 programming model) in `/api`, managed by Azure Static Web Apps.
- Database: Azure SQL Database (T-SQL), serverless free offer. Driver: `mssql` npm package.
- AI: any OpenAI-compatible Chat Completions API, called with plain `fetch` from `/api` only. Live provider: Google Gemini via its OpenAI-compatible endpoint (free tier; GitHub Models was retired July 2026). **No vendor AI SDKs** — the provider must stay swappable via `AI_ENDPOINT` / `AI_API_KEY` / `AI_MODEL`.
- Hosting/deploy: Azure Static Web Apps (Free). Push to `main` deploys via the GitHub Actions workflow Azure generated.

## Repo layout
```
/src                     static site (app_location)
  index.html
  css/style.css          dope.town look: neon colors, Barrio/Space Mono/Orbitron, chunky black-outlined buttons
  fonts/                 self-hosted woff2 fonts (OFL) — no Google Fonts, the CSP only allows 'self'
  js/
    app.js               router + bootstrapping
    api.js               fetch wrapper (handles 401 → login, slow-request message; quiet: true for background refresh)
    cache.js             recipes saved on the phone (localStorage) for instant display
    dom.js               el()/render() helpers — never use innerHTML
    quantity.js          parse typed amounts ("1,5", "1/2", "½")
    toast.js             bottom message bar with optional Undo
    scaling.js           pure scaling/rounding logic (unit-tested)
    wakelock.js          keeps the screen on in cooking mode (released on every route change)
    photo.js             resize photos on the phone (1280 px, EXIF rotation, WebP/JPEG ≤ ~300 KB), photo URLs, planPhotoChanges()
    lightbox.js          full-screen photo viewer (closed on every route change)
    search.js            list search/category filtering on the phone (pure, unit-tested)
    matching.js          "what can we cook" ingredient matching on the phone (pure, unit-tested)
    session.js           current role (editor/viewer) → canEdit()
    names.js             ingredient names in FI/EN: ingredientLabel(), catalogName()
    terms.js             common categories in FI/EN (fixed list): termLabel(), termKey()
    i18n.js              Finnish (default) / English: t('key'), displayUnit(), localNumber(), unit/category choices
    chips.js             "at home" chip input (type/suggest → chips with ✕, bin clears all), shared by #/cook and #/plan
    clipboard.js         copyLines(): copies a <ul><li> list via selection (Keep makes one checkbox per item)
    shopping.js          meal-plan shopping list: sum amounts, store sections (pure, unit-tested)
    pwa.js               service worker registration, Install app button, clearPhotoCache() on logout
    pages/               one module per page
  staticwebapp.config.json  routes, fallback, security headers, API runtime (must live in /src)
  sw.js                  service worker: network-first app files, cache-first photos, never caches other /api data
  manifest.webmanifest   installable app (icons in /src/icons)
/api                     Azure Functions (api_location)
  package.json
  src/functions/         one file per endpoint group
  src/lib/db.js          connection pool + retry for cold starts
  src/lib/auth.js        cookie sign/verify, requireAuth wrapper
  src/lib/photo.js       photo validation by file signature (JPEG/WebP/PNG), 1 MB cap, ETag
  src/lib/ai.js          provider-agnostic chat call + JSON validation
  src/lib/usage.js       claimUse(): check + record one AI use (DB, or in-memory while the DB wakes)
  src/lib/airecipe.js    "Fill with AI": recipe prompt + parseRecipe() through validateRecipe()
  src/lib/ailimits.js    daily AI limits per device / password type + family total (decideUse())
  src/lib/linktitle.js   page titles for recipe links (SSRF-safe: public addresses only)
  src/lib/wiki.js        dish photos from Wikipedia for AI ideas (free images only, User-Agent, never throws)
  src/lib/catalog.js     ingredient catalog: Finnish/English base forms, resolveIngredient(), AI translation parsing
/db/migrations           NNN_description.sql, applied manually in Azure portal Query editor
/tests                   node:test unit tests + pages.test.js (renders the real frontend in jsdom with a fake API)
SPEC.md  SETUP.md  CLAUDE.md
```

## Rules
- **Never commit secrets.** All secrets come from environment variables (see SPEC §10). Use `local.settings.json` only locally and keep it in `.gitignore`.
- **Every API endpoint except `login`, `logout` and `health` (none of which return data) must go through `requireAuth`.** Endpoints that change data (POST/PUT/DELETE) must use `requireAuth(handler, { write: true })` so read-only viewers get 403 — `tests/auth.test.js` scans the functions folder and fails if one is missing. In the UI, gate editing controls with `canEdit()` from `src/js/session.js`.
- **Parameterized SQL only** (`request.input(...)`). Never build SQL from strings.
- Recipe updates that touch ingredients/steps run in a **single transaction**.
- List endpoints must **never select `ImageData`**.
- Schema changes = a **new** migration file. Never edit an applied migration. Tell kir to run it in the Query editor, and write the SQL so it is safe to re-run where practical (`IF NOT EXISTS`).
- Keep the free tier free: no new Azure resources, no paid services, without asking kir first.
- Keep the AI call small (free tiers limit tokens per request): compact recipe list, `max_tokens` = 6000 (a ceiling: "thinking" models like Gemini 2.5+ count hidden thinking against it), daily cap enforced. GitHub Models was retired in July 2026; the live provider is Gemini (OpenAI-compatible endpoint, free tier).
- AI is optional: if `AI_ENDPOINT` is unset or the provider errors/rate-limits, the app must keep working with ingredient matching only.
- Use only standard Chat Completions fields so any OpenAI-compatible provider works; don't rely on provider-specific features.
- Frontend must work on mobile Safari and Chrome. No dependencies loaded from CDNs for core features.
- Accessibility basics: labels on inputs, alt text on photos (recipe title), focus states.
- **All interface text goes through `t('key')` from `src/js/i18n.js`, with the key added in both `fi` and `en`** (`tests/i18n.test.js` fails if one is missing). Finnish is the default. Show units with `displayUnit()` and decimals with `localNumber()`; stored recipe data stays as typed. `pages.test.js` runs in English; Finnish behaviour is tested in `i18n.test.js`.

## Testing
- `npm test` (runs `node --test tests/*.test.js`) — run before every commit. Scaling and rounding logic must stay fully covered.
- API logic that doesn't need the DB (auth tokens, JSON validation, ingredient matching) gets unit tests too.
- If something can only be verified on the live site, finish your reply with a short "Check after deploy" list.

## Commits
- Small, descriptive messages: `feat: servings scaler`, `fix: photo orientation on iPhone`.
- Work on `main` for small changes. For bigger features use a branch + PR: Static Web Apps creates a preview URL for each PR (note: previews use the same database).

## Current milestone
Milestones 1–4 done (skeleton, DB, login, recipes view/add/edit/hide) plus instant loading from the phone cache, and milestone 5 (servings scaler, cooking mode with tick-off + screen-on). Visual style now matches dope.town (keep recipe text calm/readable; respect prefers-reduced-motion). Milestone 6 done, extended to up to 10 photos per recipe with one cover (`002_multiple_photos.sql`; one-cover rule enforced by a filtered unique index — always clear the old cover before setting a new one). Photo changes in the edit form are applied after the recipe saves: deletes, then uploads in order, then cover. "Delete" in the UI = soft delete (IsHidden); restore from #/deleted. Milestone 8 search + category filter done; read-only viewer password and cook.dope.town custom domain live. Milestone 7 done: #/cook matches what you have against recipes on the phone; optional Ask AI via POST /api/suggest (OpenAI-compatible, enabled when AI_ENDPOINT/AI_API_KEY/AI_MODEL are set; /api/session reports aiEnabled). AI limits (`api/src/lib/ailimits.js`, `006_ai_limits_per_device.sql`): one use = one Ask AI / Load more tap; per device per day 30 with the full password, 5 read-only (`AI_LIMIT_EDITOR`/`AI_LIMIT_VIEWER`), plus a family total of 200 AI calls (`AI_DAILY_TOTAL`). The device is a random ID in a signed `dc_device` cookie (`deviceFor()` in auth.js), kept across logouts. The cook page also builds a shopping list: tick recipes, copy their missing ingredients one per line (shoppingList() in matching.js). Installable as an app (PWA, works offline from saved copies). Recipes have a cooked / to-try status (`Tried`, `003_tried_status.sql`): TO TRY badge, To try filter chip, one-tap "We cooked it"; recipes without the flag count as cooked (isToTry() in search.js). Interface is bilingual (Finnish default, English). Phase 2: shared ingredient catalog `dbo.Ingredients` (NameFi/NameEn, `004_ingredient_catalog.sql`); recipe ingredients keep the typed `Name` plus `CatalogId`/`NameLang`, linked on save by `resolveIngredient()` (api/src/lib/catalog.js); pages show `ingredientLabel()` (src/js/names.js) — the typed name, or the catalog name when it was typed in the other language; matching is alias-aware; editors manage the catalog at #/ingredients (edit, swap, merge, link existing, fix language guesses, AI translate). New names get their side from `langScore()` spelling, else the majority language of the same recipe (`linkNames()`); `planSideFixes()` repairs one-language names saved on the wrong side. Ask AI returns 20 ideas per batch (two AI calls side by side, cuisines split by `CUISINE_GROUPS`, each counts toward the daily cap), with "Load 20 more" up to 100 (`more: true` + `exclude` list of shown dishes; family matches only on the first batch; new cards are appended, off-screen cards use content-visibility). Ideas come from varied cuisines with an authentic name (Latin letters, Barrio font), a dish description, an English Google search icon (`recipeSearchUrl()`), and a free Wikipedia photo (`api/src/lib/wiki.js`, CSP allows upload.wikimedia.org and thumb.wikimedia.org — Wikipedia serves scaled photos from thumb.* since 2026; credit link required). "Fill with AI" in the new-recipe form (POST /api/ai-recipe, editors, one AI use; `api/src/lib/airecipe.js`): the AI writes the dish's authentic, well-rated recipe from its name; the answer goes through `validateRecipe()`, fills the form (tried = false) and adds a Google "authentic … recipe" link for comparison. AI uses are claimed via `claimUse()` (`api/src/lib/usage.js`), shared with Ask AI. Recipe links (`007_recipe_links.sql`, dbo.RecipeLinks): form section with title auto-fill via GET /api/link-title (editors; `api/src/lib/linktitle.js` — http(s) only, public IPs only, checked on every redirect, 300 KB / 5 s); `links` missing from a save = keep the saved ones. Categories: light translation via a fixed FI/EN word list in `src/js/terms.js` (unknown words shown as typed; Soup = Keitto in filters/search). Tags were removed from the UI and search (Dec 2026); the `Recipes.Tags` column stays and updates keep old values (`COALESCE(@tags, Tags)`). Ruokalista (#/plan, `008_meal_plans.sql`): a shared set of N main dishes (no days, no breakfasts); POST /api/plan-suggest (one AI use; `api/src/lib/planner.js`): picks only the family's own recipes (varied, sharing ingredients, at most one "to try"); new dishes were removed (Dec 2026) so every dish has amounts — new ideas live on #/cook; locked/avoid lists for lock & swap; only locked dishes are saved; the draft lives on the phone until accepted; old plans may still hold IdeaJson items and still render, GET /api/meal-plan[?id=N] (the newest plan, or plan N, plus `plans`: all saved plans for the history dropdown), POST /api/meal-plan, PUT /api/meal-plan/items/{id} (eaten tick). Plans are never deleted (kir wants the history). "Uusi" only empties the page on this phone (`planHidden` pref = newest id; clears at-home chips, wish and draft) until a plan is picked or a new one is accepted. Shopping list from `src/js/shopping.js` (sums units, scales to the plan's servings, skips salt/pepper/water, what's at home and eaten dishes, grouped by store section) copied to Keep with copyLines(). All SPEC milestones are complete; see SPEC §12 for ideas. Number-like inputs use type="text" + inputmode="decimal" + parseQuantity(), because type="number" rejects "1,5" on some phones. `001_init.sql` has been applied in Azure. DB access goes through `query()` in `api/src/lib/db.js`; DOM is built with `el()` from `src/js/dom.js` (no innerHTML); `el()` and `render()` skip false/null children, but native `append()`/`replaceChildren()` do not, so filter before using those. pages.test.js checks every page for stray false/null text. Update this line as milestones complete.
