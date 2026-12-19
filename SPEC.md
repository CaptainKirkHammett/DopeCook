# Family Recipe Book — Spec

A private, mobile-first recipe book for one family. Anyone in the family can add recipes, scale them to any number of servings, attach a photo of the dish, and ask an AI what to cook from the ingredients at home.

Language: Finnish (default) and English, switchable per phone (EN/FI button). Interface text, units (tl/rkl/kpl ↔ tsp/tbsp/pcs) and decimal commas follow the language; recipe content stays as written.

---

## 1. Goals

- **Shared**: any family member can add, edit and browse recipes from their phone.
- **Private**: the whole site sits behind one shared family password.
- **Practical in the kitchen**: clean recipe view, scaling, screen stays awake while cooking.
- **Free to run**: fits inside Azure free tiers; AI runs on GitHub Models' free tier by default.
- **No lock-in to one AI company**: the AI provider is a setting, not code.
- **Simple to maintain**: code lives in GitHub, edited from a phone with Claude Code; push = deploy.

## 2. Non-goals (for now)

- Individual user accounts, roles or permissions
- Scanning or OCR of recipe photos
- Meal planning, shopping lists, nutrition data
- Offline mode / installable app (could come later as a PWA)
- Multiple languages

---

## 3. Architecture

| Part | Service | Notes |
|---|---|---|
| Code, CI/CD | GitHub repo + GitHub Actions | Azure adds the deploy workflow automatically |
| Website (HTML/CSS/JS) | Azure Static Web Apps — Free plan | Served from `/src` |
| API | Azure Functions, managed by Static Web Apps | Node.js, in `/api`, same origin as the site |
| Database + photos | Azure SQL Database — free offer | Serverless; photos stored as `VARBINARY(MAX)` |
| AI suggestions | Any OpenAI-compatible chat API — default **GitHub Models** (free, rate-limited) | Called only from the API; key never reaches the browser. Optional: the site works without it |

Two Azure resources in total: one Static Web App and one SQL database (plus its logical server).

### Why these choices
- **Static Web Apps** hosts the site and the API together → no CORS, no separate Functions app, cookies just work.
- **Node.js for the API**: same language as the frontend, and the `mssql` package connects to Azure SQL with no native drivers.
- **Photos in SQL**: keeps everything free and in one place; resized photos (~200 KB) are well within the 32 GB free database.

### Free-tier guardrails
- Azure SQL free offer: "When free limit is reached" → **Auto-pause the database until next month** (never charges).
- Azure budget alert at €2/month.
- AI: GitHub Models free tier costs nothing (no card); a daily call cap in the app keeps usage well inside the free limits (see §7). If a paid provider is ever configured, set a spend limit with that provider.

---

## 4. Authentication — shared family password (+ optional read-only password)

- One password, set once as an app setting (`FAMILY_PASSWORD`). Changing the setting logs everyone out.
- Login page shows a single password field.
- `POST /api/login` compares the password using a timing-safe comparison.
- On success the API sets a session cookie:
  - Value: signed token `expiry.signature` (HMAC-SHA256 with `SESSION_SECRET`)
  - `HttpOnly; Secure; SameSite=Strict; Path=/`, valid **180 days**
  - Token also includes a hash of the current password, so changing `FAMILY_PASSWORD` invalidates all sessions
- **Every** API endpoint except `/api/login` verifies the cookie and returns `401` if invalid. The frontend redirects to the login page on `401`.
- Brute-force protection: after 10 failed logins from one IP within 15 minutes, reject further attempts for 15 minutes (tracked in the `LoginAttempts` table).
- `POST /api/logout` clears the cookie.
- **Read-only access:** an optional second password (`VIEWER_PASSWORD`) logs in as a *viewer*. Viewers can browse, scale, use cooking mode and see photos; every endpoint that changes data returns `403` for them, and the UI hides Add / Edit / Delete / Recently deleted and shows a "View only" badge. The role is stored in the signed cookie; changing either password logs out only that role. If the two passwords are the same, it counts as the family (editor) password.

The page code being public is fine: without a valid cookie, the API returns nothing.

---

## 5. Data model (Azure SQL / T-SQL)

```sql
Recipes
  RecipeId        INT IDENTITY PK
  Title           NVARCHAR(200) NOT NULL
  Description     NVARCHAR(1000) NULL
  BaseServings    DECIMAL(6,2) NOT NULL        -- servings the amounts are written for
  PrepMinutes     INT NULL
  CookMinutes     INT NULL
  Category        NVARCHAR(50) NULL            -- e.g. Main, Soup, Baking, Dessert
  Tags            NVARCHAR(400) NULL           -- comma-separated, simple
  Tried           BIT NOT NULL DEFAULT 1       -- 1 = cooked, 0 = new, to try (003_tried_status.sql)
  AddedBy         NVARCHAR(100) NULL           -- free text name, remembered on the device
  IsHidden        BIT NOT NULL DEFAULT 0       -- soft delete
  CreatedAt       DATETIME2 DEFAULT SYSUTCDATETIME()
  UpdatedAt       DATETIME2 DEFAULT SYSUTCDATETIME()

RecipeIngredients
  IngredientId    INT IDENTITY PK
  RecipeId        INT FK -> Recipes ON DELETE CASCADE
  SortOrder       INT NOT NULL
  Quantity        DECIMAL(10,3) NULL           -- NULL for "to taste"
  Unit            NVARCHAR(20) NULL            -- see unit list
  Name            NVARCHAR(200) NOT NULL
  Note            NVARCHAR(200) NULL           -- "finely chopped"
  Scales          BIT NOT NULL DEFAULT 1       -- 0 for salt to taste, a pinch, etc.

RecipeSteps
  StepId          INT IDENTITY PK
  RecipeId        INT FK -> Recipes ON DELETE CASCADE
  StepNumber      INT NOT NULL
  Instruction     NVARCHAR(2000) NOT NULL

RecipePhotos                                    -- max one photo per recipe
  PhotoId         INT IDENTITY PK
  RecipeId        INT FK -> Recipes ON DELETE CASCADE, UNIQUE
  ContentType     NVARCHAR(50) NOT NULL        -- image/jpeg or image/webp
  ImageData       VARBINARY(MAX) NOT NULL
  UploadedAt      DATETIME2 DEFAULT SYSUTCDATETIME()

LoginAttempts
  AttemptId       INT IDENTITY PK
  IpHash          VARCHAR(64) NOT NULL         -- SHA-256 of IP, not the raw IP
  Succeeded       BIT NOT NULL
  AttemptedAt     DATETIME2 DEFAULT SYSUTCDATETIME()

AiUsage
  UsageId         INT IDENTITY PK
  CalledAt        DATETIME2 DEFAULT SYSUTCDATETIME()
  InputTokens     INT NULL
  OutputTokens    INT NULL
```

Schema lives in `db/migrations/NNN_description.sql`, applied by hand in the Azure portal's Query editor, in order.

---

## 6. Features

### 6.1 Recipe list (home)
- Card grid: photo (or a neutral placeholder), title, total time, category.
- Search box: matches title, category, tags and ingredient names; every word must match; accent-insensitive. Filtering runs on the phone over the cached list (instant, works while the database sleeps). The list API returns `Tags` and `IngredientNames` for this.
- Filter by category: chips built from the categories in use (shown when there are 2+). The search is kept when you open a recipe and come back.
- Hidden recipes excluded.

### 6.2 Recipe view
- Photo, title, description, times, "Added by".
- **Servings scaler**: − / + buttons and a number field. Default = `BaseServings`.
  - Scaled quantity = `Quantity × (desired / BaseServings)`, only when `Scales = 1`.
  - Friendly rounding (see §6.6).
- Ingredient list with amounts; steps numbered.
- **Cooking mode** toggle: larger text, tap ingredients/steps to tick them off, keeps the screen awake (Screen Wake Lock API, fail silently if unsupported).
- Edit and Delete buttons. Delete is a soft delete (`IsHidden = 1`); deleted recipes appear on a "Recently deleted" page (linked at the bottom of the list) where they can be restored.

### 6.3 Add / edit recipe
- Fields: title, description, base servings, prep/cook minutes, category, tags, added by.
- "Added by" is prefilled from the device's last-used name (localStorage).
- Ingredient rows: quantity, unit (dropdown + free text), name (autofill from ingredients used in earlier recipes; picking one fills its usual unit if the unit is empty), note, "scales" checkbox (auto-unchecked when quantity is empty). Add, remove, reorder rows.
- Step rows: add, remove, reorder.
- Photo: take or choose (`<input type="file" accept="image/*">`), preview, replace, remove.
- Validation: title required, at least one ingredient, base servings > 0.

### 6.4 Dish photos
- Resize in the browser before upload: longest side **1280 px**, JPEG quality ~0.8 (WebP if supported), target ≤ 300 KB.
- Correct EXIF orientation (use `createImageBitmap(file, { imageOrientation: 'from-image' })`).
- Upload: `PUT /api/recipes/{id}/photo` with the image bytes. Reject > 1 MB server-side.
- Display: `<img src="/api/photos/{recipeId}">`, served with `Cache-Control: private, max-age=604800` and an ETag based on `UploadedAt`.
- Lazy-load images in the list (`loading="lazy"`).

### 6.5 "What can we cook?"
- Text box / chips: user types ingredients they have ("chicken, rice, peppers, cream").
- **Step 1 — instant, no AI**: match against the family's recipes by ingredient overlap. Show "You have 6 of 8 ingredients" with the missing ones listed. Pantry basics (salt, pepper, water, oil) are ignored in the count.
- **Step 2 — "Ask AI" button**: calls `POST /api/suggest`. Returns:
  - The best matches from the family recipe book, with a one-line reason each
  - Up to 3 new dish ideas that use mainly what's on hand, each with a short ingredient list and method summary
- New AI ideas can be saved as a new recipe draft with one tap (opens the add form prefilled; the user reviews before saving).

### 6.6 Units and rounding
- Units offered: `g, kg, ml, dl, l, tsp, tbsp, cup, pcs, pinch, can, clove, slice` (free text allowed).
- Rounding rules for scaled amounts:
  - `g`, `ml`: whole numbers; ≥ 1000 shown converted (1250 g → 1.25 kg) only if the user turns on "convert units"
  - `dl`, `l`, `kg`: one decimal, trailing `.0` removed
  - `tsp`, `tbsp`, `cup`: nearest ¼ shown as fractions (¼, ½, ¾, 1 ½)
  - `pcs`, `clove`, `can`, `slice`: nearest ½, minimum ½
- Scaling logic lives in one pure JS module with unit tests.

---

## 7. AI — provider-agnostic

### Design
- One small module (`api/src/lib/ai.js`) talks to an **OpenAI-compatible Chat Completions API** using plain `fetch` (no vendor SDK).
- Provider is chosen entirely by three settings: `AI_ENDPOINT`, `AI_API_KEY`, `AI_MODEL`.
- Default provider: **GitHub Models** — free, rate-limited, uses a GitHub token.
  - Endpoint: `https://models.github.ai/inference/chat/completions`
  - Model: a small, fast model from the GitHub Models catalog (e.g. `openai/gpt-4.1-mini`; check the catalog for current names)
- Switching provider = changing the three settings. Examples of other OpenAI-compatible providers: Azure OpenAI / Azure AI Foundry, Google Gemini (OpenAI-compatible endpoint), Anthropic (OpenAI-compatible endpoint), Mistral.
- Only standard Chat Completions features are used (system + user messages, `max_tokens`, `temperature`). JSON is requested in the prompt and validated in code, not via provider-specific "JSON mode", so every provider behaves the same.

### Graceful degradation
- If `AI_ENDPOINT` is not set, the "Ask AI" button is hidden; ingredient matching still works.
- If the provider returns a rate-limit error (HTTP 429) or any error, show: "AI suggestions aren't available right now — here are the matches from your recipes." Never block the rest of the page.

### Request
- Contents: the user's ingredient list + a compact list of family recipes (`id | title | ingredient names`). No photos, no "Added by" names.
- Keep the prompt small (free tiers limit tokens per request): send at most ~150 recipes; if there are more, pre-filter to the 150 with the best ingredient overlap first.
- `max_tokens` ≈ 1000, `temperature` ≈ 0.4.

### Response (validated JSON)
```json
{
  "familyMatches": [ { "recipeId": 12, "reason": "..." } ],
  "newIdeas": [ { "title": "...", "ingredients": ["..."], "method": "..." } ]
}
```
- Drop any `recipeId` that doesn't exist. Max 5 family matches, max 3 new ideas.

### Limits
- Daily cap of **30 AI calls** (counted in `AiUsage`), returning a friendly "AI limit reached for today" message.
- Expected cost on the default provider: €0.

---

## 8. API endpoints (`/api`)

| Method | Route | Purpose |
|---|---|---|
| POST | `/login` | Check password, set cookie |
| POST | `/logout` | Clear cookie |
| GET | `/session` | 200 if logged in, 401 if not |
| GET | `/recipes?q=&category=` | List (no image bytes) |
| GET | `/recipes/{id}` | Recipe with ingredients and steps |
| POST | `/recipes` | Create |
| PUT | `/recipes/{id}` | Update (replaces ingredients and steps in one transaction) |
| POST | `/recipes/{id}/hide` | Soft delete |
| POST | `/recipes/{id}/unhide` | Restore |
| GET | `/ingredients` | Ingredient names used before (+ usual unit), for autofill in the form |
| POST | `/recipes/{id}/tried` | Mark as cooked (`{ tried: true }`) or to try |
| GET | `/deleted-recipes` | Recently deleted (hidden) recipes, for the restore page |
| POST | `/recipes/{id}/photos` | Add a photo (max 10; first one becomes the cover) |
| GET | `/recipe-photos/{photoId}` | One photo's bytes |
| DELETE | `/recipe-photos/{photoId}` | Remove a photo (next one becomes cover if needed) |
| POST | `/recipe-photos/{photoId}/cover` | Make this photo the cover |
| GET | `/photos/{recipeId}` | The recipe's cover photo |
| POST | `/suggest` | AI suggestions |

All writes use parameterized queries (never string-built SQL).

---

## 9. Frontend

- Plain HTML, CSS and JavaScript modules — **no build step**, no framework. Hash-based routing (`#/recipes/42`).
- Mobile-first layout, works on desktop too. Large tap targets, readable in a kitchen.
- Cold start handling: the serverless database may be asleep. Pages first show the copy of recipes saved on the phone (localStorage) and refresh quietly in the background, which also wakes the database. Only when there is no saved copy, and a request takes > 2 s, show "Waking up the recipe book…". The API retries the DB connection for up to ~60 s. Saved recipes are cleared on logout.
- Friendly empty states ("No recipes yet — add the first one!").

---

## 10. Configuration (Static Web App → Environment variables)

| Name | Value |
|---|---|
| `SQL_CONNECTION_STRING` | ADO.NET-style connection string for the database |
| `FAMILY_PASSWORD` | The shared family passphrase (full access) |
| `VIEWER_PASSWORD` | Optional read-only passphrase (browse only) |
| `SESSION_SECRET` | Long random string (≥ 32 chars) |
| `AI_ENDPOINT` | Chat Completions URL — default `https://models.github.ai/inference/chat/completions`. Leave unset to turn AI off |
| `AI_API_KEY` | For GitHub Models: a fine-grained GitHub token with the **Models: read** permission |
| `AI_MODEL` | Model name, e.g. `openai/gpt-4.1-mini` |

None of these values are ever committed to the repo.

---

## 11. Build order (milestones)

1. **Skeleton**: repo structure, `staticwebapp.config.json`, a hello-world page and `/api/health`; first deploy works.
2. **Database**: `001_init.sql`; API connects; `/api/recipes` returns an empty list.
3. **Login**: password page, cookie, every endpoint protected.
4. **Recipes**: list, view, add, edit, hide.
5. **Scaling**: scaling module + tests, servings control, cooking mode.
6. **Photos**: resize, upload, display, replace/remove.
7. **What can we cook?**: overlap matching first (fully usable on its own), then the AI endpoint.
8. **Polish**: search, categories, empty states, cold-start message.
9. **Finnish/English**: interface in Finnish (default) or English; shared ingredient catalog (`dbo.Ingredients`, NameFi/NameEn) that recipe ingredients link to on save (`CatalogId`, `NameLang`). Recipes show the typed name, or the catalog name when typed in the other language. "What can we cook" matches either language. Editors manage the catalog at `#/ingredients`: edit names, swap, merge duplicates, link older recipes, fill missing names with AI (same daily cap).

## 12. Ideas for later

- Power BI report on the recipe database (most-made dishes, ingredient trends)
- PWA install + offline reading
- "Cooked it" log with dates and comments
- Shopping list from selected recipes
