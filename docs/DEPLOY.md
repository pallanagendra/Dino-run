# Deploying the web version: dev and production

Same design as the pegboard repo's pipeline, with two environments instead of three. It takes about 20 minutes the first time, and you can reuse pegboard's Cloudflare account.

```
 your laptop                GitHub                          Cloudflare Pages (project "dino-run")
 ───────────   push   ┌───────────────┐  tests pass
 feature/xyz ───────▶ │ PR → develop  │ ────────────▶  dev         https://dev.dino-run-9p9.pages.dev
                      └───────────────┘
                      ┌───────────────┐  tests pass
                      │ PR → main     │ ────────────▶  (you click "Approve")
                      └───────────────┘                    ▼
                                                       production  https://dino-run-9p9.pages.dev
                                                                   https://games.dino.pegboard.page
                                                                     ▲ one CNAME record at your DNS provider (step 7)
```

| Workflow | What it does |
|---|---|
| `ci.yml` | On every pull request: builds the web version, checks it (`scripts/web-check.mjs`), runs the unit tests |
| `deploy.yml` | On push to `develop` → CI → **dev**. On push to `main` → CI → **production** (waits for your approval) |
| `deploy-env.yml` | Reusable: build for one environment, `wrangler pages deploy` to Cloudflare Pages, smoke-test the live address |
| `redeploy.yml` | Manual deploy of any branch or tag to dev or production (also how you roll back) |

The web build never changes `www/index.html`, the file the iOS and Android apps bundle. It copies it into `dist/` and adds the per-environment parts: a "DEV" badge, `noindex` and `robots.txt` on dev, security headers, a 404 page, and `build-info.json`, which the smoke test uses to confirm the live site is serving this exact commit.

---

## 1. Cloudflare keys

Use the same Cloudflare account as pegboard.

1. **Account ID:** dash.cloudflare.com → **Workers & Pages**. It's in the right-hand column, a 32-character code.
2. **API token:** **My Profile → API Tokens → Create Token → Custom token**.
   - Name: `GitHub deploy – dino-run`
   - Permissions: `Account` · `Cloudflare Pages` · `Edit`
   - Account resources: `Include` · your account
   - **Create Token**, then copy it. Cloudflare shows it only once.

   You can't copy pegboard's existing token out of GitHub, because secrets can't be read back. A second token is cleaner anyway: you can revoke one without breaking the other.

## 2. Give GitHub the keys

`Dino-run` repo → **Settings → Secrets and variables → Actions → New repository secret**:

| Name | Value |
|---|---|
| `CLOUDFLARE_API_TOKEN` | the token from step 1.2 |
| `CLOUDFLARE_ACCOUNT_ID` | the Account ID from step 1.1 |

## 3. Make `develop` the default branch

**Settings → General → Default branch** → `develop`. New pull requests then target `develop` by default.

## 4. Set up the two environments

**Settings → Environments** → **New environment** for each:

| Environment | Deployment branches and tags | Protection |
|---|---|---|
| `dev` | Selected branches → `develop` | none |
| `production` | Selected branches → `main` | **Required reviewers** → add yourself (leave *Prevent self-review* unticked) |

**Create `production` before anything is merged into `main`.** If GitHub creates it automatically, it has no approval rule, and production would deploy without waiting for you.

## 5. Retire the old GitHub Pages copy

The GitHub Pages workflow is gone, so `pallanagendra.github.io/Dino-run` no longer updates.

- **Settings → Pages → Unpublish site**, so nobody finds the stale copy.
- Close pull request #4: it fixed the GitHub Pages workflow, which this pipeline replaces.

## 6. First deploys

1. **Dev:** merge the pipeline pull request into `develop`. **Actions → Deploy** runs **test → dev**. The run's summary shows the address, normally `https://dev.dino-run-9p9.pages.dev`.
   - The name `dino-run` was already taken on `pages.dev`, so Cloudflare named the project's address `dino-run-9p9.pages.dev`. That's the address used throughout this guide.
   - On a brand-new project, the dev address can take a few minutes to get its HTTPS certificate. If the smoke test times out, wait 10 minutes and click **Re-run failed jobs**.
2. **Production:** open a pull request **develop → main** and merge it. The run pauses at **production: Waiting for review**. Click **Review deployments → production → Approve and deploy**. You'll get `https://dino-run-9p9.pages.dev`.

## 7. Put production on games.dino.pegboard.page

Do these in this order:

1. **Tell Cloudflare first:** dashboard → **Workers & Pages** → `dino-run` → **Custom domains** → **Set up a custom domain** → `games.dino.pegboard.page` → **Continue**.
2. **Add the DNS record** where `pegboard.page` is managed (for example Hostinger: hPanel → Domains → pegboard.page → DNS / Nameservers):
   - Delete any existing record named `games.dino`.
   - Add **Type** `CNAME`, **Name** `games.dino`, **Target** `dino-run-9p9.pages.dev` (exactly what Cloudflare showed), and leave **TTL** at the default.
3. **Wait** for the custom domain to show **Active** in Cloudflare. That's usually minutes, at most 24 hours, and Cloudflare issues the HTTPS certificate automatically. `.page` domains only work over HTTPS, so the address won't open before then.
4. **Tell the pipeline the public address:** GitHub → **Settings → Environments → production → Environment variables → Add variable**: `SITE_URL` = `https://games.dino.pegboard.page`.
5. **Redeploy production:** **Actions → Redeploy → Run workflow** → branch `main` → environment `production` → approve. The smoke test now checks your domain, and the build adds a canonical link and `sitemap.xml`.

## 8. Protect the branches (optional, recommended)

**Settings → Rules → Rulesets → New branch ruleset**:

- **Target:** `main` and `develop`.
- **Restrict deletions**, **Block force pushes**.
- **Require a pull request before merging** (0 approvals if you work alone).
- **Require status checks to pass:** `Build, check and test`. It appears in the list after CI has run once.

---

## Day to day

```bash
git switch develop && git pull
git switch -c feature/my-change
# edit www/index.html, then try it locally:
npm run web:dev          # http://localhost:8080 with the DEV badge
npm run web:verify       # what CI runs
git commit -am "My change" && git push -u origin feature/my-change
```

1. Open a pull request into `develop`. CI runs on it, and merging deploys to **dev**.
2. When dev looks good, open a pull request **develop → main**. Merging it, then approving, deploys to **production**.
3. After changing the game, also run `npx cap sync` so the iOS and Android apps get the same `www/index.html`.

**Roll back:** **Actions → Redeploy → Run workflow**, pick an older tag or commit's branch, choose `production`, and approve.
