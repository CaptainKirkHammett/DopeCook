# Setup checklist — what kir does by hand

Everything else is code that Claude Code writes. Do these once, roughly in this order. Desktop browser is easiest for the Azure portal steps.

## 1. GitHub
- [ ] Create a new repository, e.g. `family-recipes` (public or private both work with Static Web Apps).
- [ ] Add `SPEC.md`, `CLAUDE.md` and `SETUP.md` to the root and commit.

## 2. Azure account and cost safety
- [ ] Sign in at portal.azure.com (create an account if needed; a card is required).
- [ ] Create a **resource group**, e.g. `rg-family-recipes`, in a nearby EU region.
- [ ] **Cost Management → Budgets**: create a budget of €2/month with an email alert at 50% and 100%.

## 3. Azure SQL Database (free offer)
- [ ] Go to Azure SQL → Create SQL Database → choose **"Try for free" / Apply free offer**. Check the banner says the free offer is applied and the estimated cost is 0.
- [ ] Resource group: `rg-family-recipes`. Database name: `recipes`.
- [ ] Create a new server (pick a nearby EU region that offers the free database). Authentication: **SQL authentication**; save the admin login and password in your password manager.
- [ ] "Behavior when free limit reached": **Auto-pause the database until next month**.
- [ ] Networking: allow **Azure services and resources to access this server** = Yes. Add your current IP too, so the portal Query editor works.
- [ ] After creation: open the database → **Query editor** → sign in → paste and run `db/migrations/001_init.sql` (Claude Code will create it in milestone 2).
- [ ] Copy the **ADO.NET connection string** (Settings → Connection strings) and fill in the password.

## 4. AI token (GitHub Models — free)
Can wait until milestone 7; the site works without it.
- [ ] GitHub → Settings → Developer settings → **Personal access tokens → Fine-grained tokens** → Generate new token.
- [ ] Name `family-recipes-ai`, set an expiry (e.g. 1 year — note the date to renew), repository access: **Public repositories (read-only)** is enough.
- [ ] Permissions → Account permissions → **Models: Read-only**. Nothing else.
- [ ] Generate and store the token in your password manager.
- [ ] Optional: try models at github.com/marketplace/models and note the name of a small, fast one (e.g. `openai/gpt-4.1-mini`).

## 5. Azure Static Web App
- [ ] Create → Static Web App → resource group `rg-family-recipes`, name `family-recipes`, plan **Free**.
- [ ] Source: **GitHub**, sign in, pick the repo and the `main` branch.
- [ ] Build details: preset **Custom**, App location `/src`, Api location `/api`, Output location (leave empty).
- [ ] Create. Azure commits a workflow file to `.github/workflows/` — pull or let Claude Code see it before the next push.

## 6. App settings (secrets)
Static Web App → **Settings → Environment variables** → Production. Add:
- [ ] `SQL_CONNECTION_STRING` — from step 3
- [ ] `FAMILY_PASSWORD` — a long passphrase, e.g. four random words (full access)
- [ ] `VIEWER_PASSWORD` — optional, a different passphrase for read-only access
- [ ] `SESSION_SECRET` — a long random string (40+ characters; a password manager can generate one)
- [ ] `AI_ENDPOINT` — `https://models.github.ai/inference/chat/completions`
- [ ] `AI_API_KEY` — the GitHub token from step 4
- [ ] `AI_MODEL` — e.g. `openai/gpt-4.1-mini`
- [ ] Save.

## 7. First check
- [ ] Open the Static Web App's URL (shown on its Overview page, e.g. `https://<random-name>.azurestaticapps.net`).
- [ ] Log in with the family password, add a test recipe, scale it, add a photo.
- [ ] Share the URL and the password with the family.

## Later
- Switching AI provider (e.g. to Gemini or Azure OpenAI): change `AI_ENDPOINT`, `AI_API_KEY`, `AI_MODEL`. No code change.
- GitHub token expired → AI button shows "not available"; create a new token and update `AI_API_KEY`.
- Changing the read-only password: edit `VIEWER_PASSWORD` → only viewers are logged out. Delete it to turn read-only access off.
- Changing the family password: edit `FAMILY_PASSWORD` → everyone is logged out and uses the new one.
- Custom domain (optional, ~€10–15/year): Static Web App → Custom domains.
- Power BI: connect to the Azure SQL database with the same server name and a read-only SQL user.

## Optional: AI limits (Azure → Static Web App → Environment variables)

Needs `006_ai_limits_per_device.sql` run in the Query editor. Leave these unset for the defaults.

| Name | Default | Meaning |
|---|---|---|
| `AI_LIMIT_EDITOR` | 30 | AI uses per device per day with the full password (one use = one Ask AI or Load more tap) |
| `AI_LIMIT_VIEWER` | 5 | AI uses per device per day with the read-only password |
| `AI_DAILY_TOTAL` | 200 | AI calls per day for the whole family (a tap makes up to 2), to protect the free quota |
