> [!NOTE]
> This repo is merged and a part of [tsnyk/system](https://github.com/tsnyk/system) now.

# Personal CMS

A self-hosted, headless content management system for a personal website. It is built on
**Payload 3**, **Next.js 16**, **PostgreSQL 18** and **Clerk**, and ships as a single Docker image
published to GHCR.

- **Admin dashboard** at `/admin`, a custom Next.js app built with shadcn/ui and ReUI, for
  writing, scheduling and publishing posts and pages, and for managing media, categories, tags
  and authors. Sign-in uses Clerk's own components, so every sign-in method enabled in Clerk
  (passkeys, Google, GitHub, …) appears automatically. Only your allowlisted Clerk account can get in.
- **Content API** at `/api/v1`, a read-only, versioned JSON API. Your website calls it with a
  bearer secret, and it returns only published content.

The CMS is independent of the website: the website consumes it over HTTP only.

---

## Contents

1. [Overview](#1-overview)
2. [Architecture](#2-architecture)
3. [Technology stack](#3-technology-stack)
4. [Local development](#4-local-development)
5. [Clerk configuration](#5-clerk-configuration)
6. [Authorizing your Clerk user](#6-authorizing-your-clerk-user)
7. [PostgreSQL](#7-postgresql)
8. [API secret generation](#8-api-secret-generation)
9. [Environment variables](#9-environment-variables)
10. [Local Docker deployment](#10-local-docker-deployment)
11. [GitHub Actions](#11-github-actions)
12. [GHCR](#12-ghcr)
13. [Production deployment on `rn`](#13-production-deployment-on-rn)
14. [Caddy](#14-caddy)
15. [Cloudflare Tunnel](#15-cloudflare-tunnel)
16. [API usage examples](#16-api-usage-examples)
17. [Content schema](#17-content-schema)
18. [Backup and restore](#18-backup-and-restore)
19. [Updates and rollback](#19-updates-and-rollback)
20. [Troubleshooting](#20-troubleshooting)
21. [Security model and design decisions](#21-security-model-and-design-decisions)

Further reading: [`docs/API.md`](docs/API.md) · [`docs/DEPLOYMENT.md`](docs/DEPLOYMENT.md)

---

## 1. Overview

| Feature | Details |
| --- | --- |
| Posts | Title, unique auto-generated slug (editable), excerpt, rich text, featured image, author, categories, tags, SEO group, featured flag, auto reading time |
| Pages | About, Projects, Privacy Policy, …: same editor and publishing workflow |
| Publishing | Drafts, version history with restore, **scheduled publish/unpublish**, embargo via future `publishedAt`, archive flag |
| Admin UI | Dashboard, data-grid lists with search/filters/bulk actions, Lexical editor with Markdown shortcuts, media library with drag-and-drop upload, ⌘K command menu, dark mode, Clerk account popup with connected OAuth accounts, Customization page (sidebar name, tagline, icon and favicon) |
| Git backup | Git page: up to 10 HTTPS remotes, each with its own branch, commit author, encrypted access token and choice of content (posts and pages as Markdown + JSON, taxonomies, settings, optionally media files). **Automatic backup** (per remote) after any create, change, publish or delete, debounced: 30 s after edits pause, at most every 5 min while they continue. **Restore** any of the last 30 backups: items are matched by slug (media by file content), overwritten or created, never deleted, with IDs remapped in every reference. Runs in-process with isomorphic-git (no `git` binary); working copies go to `GIT_BACKUP_DIR` (default: the OS temp dir) and are deleted after each run |
| Rich text | Headings (h2–h4), paragraphs, bold/italic/underline/strike/inline code, links (http/https/mailto/tel or internal), ordered/unordered/check lists, quotes, horizontal rules, images, code blocks |
| Media | JPEG/PNG/WebP/AVIF/GIF, size limit, MIME + content sniffing, alt text required, focal point & crop, WebP variants (thumbnail/card/large) + OG image, EXIF/GPS stripped |
| Taxonomy | Categories (name, slug, description), Tags (name, slug), Authors (public profiles) |
| Content API | Pagination, search, category/tag/featured filters, sorting, field selection, JSON or HTML body, ETag/304, rate limiting |
| Ops | `/api/health`, structured JSON logs, automatic migrations, backup script, Docker health checks |

## 2. Architecture

```
                 ┌──────────────────────── rn (Debian 13) ─────────────────────────┐
 Browser ─┐      │                                                                 │
          │ TLS  │  cloudflared ──▶ Caddy :80 (127.0.0.1) ──▶ cms :9567 (127.0.0.1)  │
 Website ─┴─▶ Cloudflare ─tunnel─┘                                 │               │
 (server)        │                                      backend network (internal) │
                 │                                                 ▼               │
                 │                                    PostgreSQL 18 (no ports)     │
                 │                                    ./data/postgres  ./data/media│
                 └─────────────────────────────────────────────────────────────────┘
```

Inside the `cms` container there is one Next.js server with:

| Path | Purpose | Authentication |
| --- | --- | --- |
| `/admin/*` | Admin app (server components + server actions) | Clerk session + allowlist, checked by the proxy **and** by every page and server action |
| `/api/<collection>` | Payload REST (not used by the admin UI) | Clerk session + allowlist, same-origin for writes |
| `/api/v1/*` | Public Content API (read-only) | `Authorization: Bearer <CMS_API_SECRET>` |
| `/api/health` | Health probe | None (no sensitive data) |
| `/api/media/file/*` | Image files | None (public so the website can embed them) |
| `/sign-in`, `/unauthorized` | Clerk sign-in UI | None |

### Authentication boundaries

```
 Admin (browser)                                   Website (server-side)
 ───────────────                                   ─────────────────────
 Clerk session cookie (__session)                  Authorization: Bearer <secret>
      │                                                 │
      ▼                                                 ▼
 proxy.ts (clerkMiddleware): verify session          /api/v1 router
   (signature, exp, azp), UX redirect                  1. auth-failure lockout per IP
      │                                              2. constant-time key check (rotation)
      ├─ admin pages + server actions                3. rate limit
      │    src/admin/context.ts on every call:       4. GET/HEAD only (405 otherwise)
      │    1. Clerk user ID ∈ allowlist              5. strict query validation (400)
      │    2. load/provision Payload `users` record  6. Local API + server-side publish filter
      │    3. Local API *as that user*,              7. whitelist serializers
      │       overrideAccess: false
      │    (Next.js rejects cross-origin actions)
      │
      └─ Payload REST: custom auth strategy "clerk"
           (same checks + same-origin for writes)
      │
      ▼
 Payload access control: every collection requires an authenticated admin
```

Clerk only proves identity. **Payload stays the single authorization system**, so there are not
two competing auth layers. No Payload password, registration or reset flow exists
(`disableLocalStrategy`). Hiding UI isn't relied upon: the allowlist and Payload access control
run server-side on every admin page, server action and REST call, whether or not `proxy.ts` runs.

### Repository layout

```
.
├── .github/workflows/docker-build.yml   CI: lint, typecheck, tests, migration check, audit, image, smoke test, GHCR push
├── Dockerfile                           Multi-stage build → non-root Next.js standalone image
├── compose.yaml                         Production stack (cms + PostgreSQL)
├── .env.example                         All configuration, documented
├── deploy/Caddyfile.cms                 Caddy site block to append on rn
├── scripts/
│   ├── backup.sh                        pg_dump + media archive with retention
│   └── smoke-test.sh                    Boots compose stack from an image and probes security boundaries
├── docs/API.md · docs/DEPLOYMENT.md
├── src/
│   ├── payload.config.ts                Payload config (collections, Postgres, jobs, logger)
│   ├── proxy.ts                         Next.js proxy: Clerk session refresh + admin redirects
│   ├── instrumentation.ts               Env validation, eager init + migrations, graceful shutdown
│   ├── access/                          Access-control functions
│   ├── auth/                            Clerk strategy, allowlist, origin (CSRF) check
│   ├── collections/                     Posts, Pages, Categories/Tags/Authors, Media, Users
│   ├── fields/                          Slug, SEO, publishing, rich-text editor config
│   ├── content-api/                     /api/v1 router, API-key auth, query schemas, serializers, rate limiter
│   ├── admin/                           Admin server layer: auth context, server actions, services, form schemas
│   ├── components/admin/                Admin UI: shell, data grids, document editor, media library
│   ├── components/editor/               Lexical editor (nodes emit Payload-compatible JSON)
│   ├── components/ui/ · components/reui/ shadcn/ui and ReUI components (generated by the shadcn CLI)
│   ├── app/(app)/admin/                 Admin routes
│   ├── app/(app)/(auth)/                /sign-in, /unauthorized (Clerk components)
│   ├── app/(payload)/api/               Payload REST (media file serving)
│   ├── app/api/v1/[[...path]]/          Content API entry point
│   ├── app/api/health/                  Health endpoint
│   ├── lib/                             env validation, slugify, rich-text utilities
│   └── migrations/                      Committed database migrations
└── tests/
    ├── unit/                            Pure logic: keys, slugs, validation, rate limits, env, editor JSON
    └── integration/                     Real PostgreSQL + Payload + Clerk JWT verification, admin services and actions
```

## 3. Technology stack

| Component | Version | Notes |
| --- | --- | --- |
| Payload CMS | 3.96.0 | `@payloadcms/next`, `db-postgres`, `richtext-lexical`, `ui` pinned to the same version |
| Next.js | 16.4.6 | Payload's tested line; `output: 'standalone'`; `proxy.ts` (Next 16 middleware) |
| React | 19.2.9 | |
| Node.js | 24.24.0 LTS | Payload requires `^22.23.5 \|\| ^24.22.3` |
| PostgreSQL | 18.7 (alpine) | via `@payloadcms/db-postgres` (Drizzle, `pg` pool) |
| Clerk | `@clerk/nextjs` 7.13, `@clerk/backend` 3.38 | |
| Zod | 4.6 | env + query validation |
| Tailwind CSS | 4.3 | |
| shadcn/ui | CLI 4.24, `base-nova` style | Base UI primitives; components are copied into `src/components/ui` |
| ReUI | registry `@reui` | Data grid (TanStack Table 9) and badges, in `src/components/reui` |
| Lexical | 0.50.0 | Same version as Payload's editor, so stored JSON stays compatible |
| Forms | react-hook-form 7.93 + Zod | The same schemas validate in the browser and in server actions |
| pnpm | 10.34 | via Corepack (`packageManager` field) |
| Testing | Vitest 4, ESLint 10, TypeScript 5.9 | |

Every dependency is pinned exactly in `package.json`, and `pnpm-lock.yaml` is committed. Docker base
images are pinned to patch versions.

> **Payload's bundled admin panel is not mounted.** Payload serves as the backend (schema,
> migrations, drafts and versions, access control, uploads, jobs), and the admin UI is a
> separate Next.js app that calls Payload's Local API from server components and server actions,
> always as the signed-in user with `overrideAccess: false`. The editor's Lexical nodes write the
> same JSON as Payload's own editor.

## 4. Local development

Prerequisites: Node.js 24, Corepack (`corepack enable`), and Docker (for PostgreSQL).

```bash
git clone git@github.com:tsundereyuki/cms.git && cd cms
corepack enable
pnpm install

# PostgreSQL for development (loopback only)
docker run -d --name personal-cms-devdb -e POSTGRES_USER=cms -e POSTGRES_PASSWORD=devpassword \
  -e POSTGRES_DB=cms -p 127.0.0.1:55432:5432 postgres:18.7-alpine

cp .env.example .env
# Edit .env:
#   PUBLIC_SERVER_URL=http://localhost:3000
#   DATABASE_URL=postgres://cms:devpassword@127.0.0.1:55432/cms
#   PAYLOAD_SECRET / CMS_API_SECRETS: generate (see §8)
#   CLERK_*: keys from a Clerk *development* instance (§5), your user ID in CLERK_ALLOWED_USER_IDS

pnpm migrate     # apply migrations
pnpm dev         # http://localhost:3000/admin
```

Useful scripts:

| Command | Purpose |
| --- | --- |
| `pnpm dev` / `pnpm build` / `pnpm start` | Next.js |
| `pnpm lint` · `pnpm typecheck` | ESLint · `tsc --noEmit` |
| `pnpm test:unit` | Unit tests (no DB) |
| `TEST_DATABASE_URL=postgres://… pnpm test:int` | Integration tests. **Drops and recreates the `public` schema of that database**, so use a disposable one. |
| `pnpm migrate:create <name>` | Generate a migration after changing collections |
| `pnpm migrate` · `pnpm migrate:status` | Apply / inspect migrations |
| `pnpm generate:types` | Regenerate `payload-types.ts` after config changes |
| `pnpm dlx shadcn@4.24.1 add <component>` | Add a shadcn/ui component (or `@reui/<name>` for ReUI) |
| `pnpm generate:secret` | Print a random secret |
| `./scripts/smoke-test.sh personal-cms:local` | Smoke-test a built image |

**Schema workflow:** change a collection → `pnpm generate:types` → `pnpm migrate:create add_x`
→ review the generated SQL → `pnpm migrate` → commit the migration. CI fails if a config
change has no migration. Dev "push" mode is off by default (`DATABASE_PUSH=true` enables it for
throwaway experiments), so development and production schemas cannot drift.

## 5. Clerk configuration

Create **two Clerk instances**, Development for local work and Production for
`cms.yuki.in.th`. In the Clerk Dashboard:

1. **Create application** → choose the sign-in methods you use (e.g. email + passkey, Google,
   GitHub). OAuth providers are configured under **Configure → SSO connections** (social
   connections). Every provider enabled there appears on `/sign-in` without code changes; use
   your own OAuth credentials for production instances.
2. **Configure → Restrictions** (or *User & authentication → Restrictions / Access mode*):
   set **Sign-up mode → Restricted**, so nobody can create an account. In development you can
   create your own user from **Users → Create user**. Optional: enable the **Allowlist** with
   your email address (production allowlists are a paid feature; the CMS's own allowlist below
   is what actually enforces access).
3. **Configure → Paths:** sign-in URL `/sign-in`, after sign-in `/admin`. The app also passes
   these explicitly.
4. **Production instance → Domains:** add `cms.yuki.in.th`, then create the DNS records Clerk
   shows (`clerk.cms.yuki.in.th`, `accounts.…`, email DKIM CNAMEs) in Cloudflare. Clerk-hosted
   CNAMEs must be **DNS only (grey cloud)**.
5. **Configure → API keys:** copy the **Publishable key** → `CLERK_PUBLISHABLE_KEY` and the
   **Secret key** → `CLERK_SECRET_KEY`. Under **Show JWT public key → PEM**, copy the key
   → `CLERK_JWT_KEY` (recommended; enables networkless token verification).
6. Recommended: **Sessions** → set a sensible maximum lifetime (e.g. 7 days) and inactivity
   timeout; **Multi-factor** → enable a second factor for your account.

The keys are read at **runtime**, not baked into the image, so one image works with any instance.

**Connecting OAuth accounts.** In the admin, open the user menu → **Account & connections**
(a popup with Clerk's `UserProfile`, also in the ⌘K menu). Under **Connected accounts** you can link or unlink any
provider enabled on the instance, add passkeys, and set up two-factor authentication. Linking a
provider to your existing user keeps the same Clerk user ID, so the allowlist still matches. Signing
in with a provider account that is *not* linked creates a different Clerk user (if sign-up is open),
and that user is denied.

**Using an existing production instance shared with other apps** (e.g. primary domain
`yuki.in.th` with many `*.yuki.in.th` apps): this works without extra Clerk configuration,
because subdomains of the primary domain share the instance automatically. Reuse its keys, and
skip steps 1, 3 and 4. Don't change instance-wide **Paths**, because other apps rely on them;
the CMS passes its own `/sign-in` URL explicitly. The CMS still admits only the IDs in
`CLERK_ALLOWED_USER_IDS`, and it rejects session tokens issued to sibling apps, because their
`azp` claim doesn't match `PUBLIC_SERVER_URL`. An integration test covers both cases.

## 6. Authorizing your Clerk user

Access is granted by **Clerk user ID**, which is immutable. Emails can be changed or reassigned.

1. Sign in once (or create your user in the Clerk Dashboard).
2. Clerk Dashboard → **Users** → your user → copy **User ID** (`user_2xYz…`).
3. Set `CLERK_ALLOWED_USER_IDS=user_2xYz…` (comma-separate several) and restart the CMS.

On your first sign-in the CMS creates a matching admin record automatically. Anyone else who
signs in through Clerk, even with a valid session, sees **Access denied** and is treated as
anonymous by every API. Removing an ID takes effect on the next request.

## 7. PostgreSQL

- Runs as the `db` service on an `internal` Docker network: no published port and no
  internet access. Only the `cms` container can reach it.
- Data lives in `./data/postgres` (bind mount). It is initialized with `--data-checksums`.
- Connection pooling via `pg.Pool` (`DATABASE_POOL_MAX`, default 10).
- Payload runs writes inside transactions. Every slug has a **unique index**, relationships
  have foreign keys, and filter/sort columns are indexed.
- **Migrations** in `src/migrations` are applied automatically when the production container
  starts (`prodMigrations`). Migrations are additive and never drop or recreate the database.
  Deploying a new image can't wipe data.

## 8. API secret generation

```bash
openssl rand -base64 48 | tr -d '\n/+=' | cut -c1-48
# or: pnpm generate:secret
```

Put the value in the CMS `.env` (`CMS_API_SECRETS`) **and** in your website's server-side
environment. Never put it in a `NEXT_PUBLIC_*` variable or any client bundle. Secrets must be ≥ 32
characters. Several comma-separated values may be active at once for rotation ([docs/API.md](docs/API.md#rotating-a-key-zero-downtime)).
Optional preview keys (`CMS_API_PREVIEW_SECRETS`) additionally allow `?preview=true` for drafts.

## 9. Environment variables

| Variable | Required | Default | Description |
| --- | --- | --- | --- |
| `PUBLIC_SERVER_URL` | ✅ | | Public origin, e.g. `https://cms.yuki.in.th` (no trailing slash) |
| `PAYLOAD_SECRET` | ✅ | | ≥ 32 random chars |
| `DATABASE_URL` | ✅ (outside Compose) | | Compose builds it from the `POSTGRES_*` values |
| `POSTGRES_USER` / `POSTGRES_PASSWORD` / `POSTGRES_DB` | ✅ (Compose) | `cms` / – / `cms` | Use a URL-safe password (`openssl rand -hex 24`) |
| `DATABASE_POOL_MAX` | | `10` | Pool size |
| `CLERK_PUBLISHABLE_KEY` | ✅ | | `pk_live_…` / `pk_test_…` |
| `CLERK_SECRET_KEY` | ✅ | | `sk_live_…` / `sk_test_…` |
| `CLERK_JWT_KEY` | recommended | | PEM public key for networkless verification (`\n` escapes allowed) |
| `CLERK_ALLOWED_USER_IDS` | ✅ (prod) | | Comma-separated Clerk user IDs |
| `CMS_API_SECRETS` | ✅ | | Comma-separated read keys (≥ 32 chars each) |
| `CMS_API_PREVIEW_SECRETS` | | | Comma-separated preview keys |
| `CMS_API_RATE_LIMIT_PER_MINUTE` | | `600` | Per client IP |
| `CMS_API_AUTH_FAILURES_PER_MINUTE` | | `20` | Failed-auth lockout threshold per IP |
| `CMS_API_CACHE_MAX_AGE` | | `60` | Seconds, for `Cache-Control` |
| `MEDIA_MAX_FILE_SIZE_MB` | | `10` | Upload limit |
| `LOG_LEVEL` | | `info` | `fatal`…`trace` |
| `CMS_IMAGE` | | `ghcr.io/tsundereyuki/cms:latest` | Image tag to run |
| `CMS_PORT` | | `9567` | Loopback port for Caddy |
| `CMS_UID` / `CMS_GID` | | `1000` | Host owner of `./data/media` |
| `CMS_MEMORY_LIMIT` / `CMS_CPU_LIMIT` / `DB_MEMORY_LIMIT` | | `1g` / `2` / `768m` | Resource limits |

Invalid configuration stops the container at startup with a message naming the variable.
The message never includes the value.

## 10. Local Docker deployment

```bash
docker build -t personal-cms:local .
./scripts/smoke-test.sh personal-cms:local     # optional: automated checks

mkdir -p data/media data/postgres
cp .env.example .env    # fill in; set PUBLIC_SERVER_URL=http://127.0.0.1:9567 and CMS_IMAGE=personal-cms:local
docker compose up -d
open http://127.0.0.1:9567/admin
```

## 11. GitHub Actions

`.github/workflows/docker-build.yml` runs on pushes to `main`, on `v*.*.*` tags, on pull requests (no
publish), and via **Run workflow** (manual dispatch).

1. **verify** runs `pnpm install --frozen-lockfile`, ESLint, `tsc`, unit tests, and integration
   tests against a PostgreSQL 18 service container. It also checks that **migrations match the
   schema** and runs `pnpm audit` (blocking on critical, reporting high).
2. **image** uses Buildx with the GitHub Actions cache. It builds the image, then runs
   `scripts/smoke-test.sh` against it: the real Compose stack, migrations, auth boundaries and
   container hardening. Only then does it push to GHCR, with **SLSA provenance (`mode=max`) and
   an SBOM** attached.

Image tags:

| Trigger | Tags |
| --- | --- |
| push to `main` | `latest`, `sha-<short>` |
| tag `v1.2.3` | `v1.2.3`, `v1.2`, `sha-<short>` |
| pull request | built & smoke-tested, not pushed |

No repository secrets are needed: the workflow authenticates to GHCR with the built-in
`GITHUB_TOKEN` (`packages: write`). The image name derives from the repository owner
(`ghcr.io/<owner>/cms`). Registry credentials are never written into the image.

Release:

```bash
git tag -a v1.0.0 -m "v1.0.0" && git push origin v1.0.0
```

## 12. GHCR

After the first successful run the package appears under **GitHub → your profile → Packages
→ personal-cms**.

- **Link it to the repository** (Package settings → *Connect repository*) so it inherits access and
  shows up on the repo page.
- **Visibility:** *Package settings → Change visibility*. **Public** means `rn` can pull without
  credentials. The image contains no secrets, so this is safe. **Private** requires a
  `read:packages` token on `rn`:

  ```bash
  echo '<classic PAT with read:packages>' | docker login ghcr.io -u tsundereyuki --password-stdin
  ```

- If the first push fails with `permission_denied: write_package`, open *Package settings →
  Manage Actions access* and give this repository the **Write** role.

## 13. Production deployment on `rn`

Full walkthrough: **[docs/DEPLOYMENT.md](docs/DEPLOYMENT.md)**. Short version:

```bash
mkdir -p ~/containers/_own/cms/data/{media,postgres} && cd ~/containers/_own/cms
REPO=https://raw.githubusercontent.com/tsundereyuki/cms/main
curl -fsSLO $REPO/compose.yaml
curl -fsSLo .env.example $REPO/.env.example
curl -fsSLo backup.sh $REPO/scripts/backup.sh && chmod +x backup.sh
cp .env.example .env && chmod 600 .env && nano .env
docker compose pull && docker compose up -d
docker compose ps && curl -s http://127.0.0.1:9567/api/health
```

Then add the Caddy block (§14) and the tunnel hostname (§15).

## 14. Caddy

Append [`deploy/Caddyfile.cms`](deploy/Caddyfile.cms) to `/etc/caddy/Caddyfile`, then validate and reload:

```caddyfile
http://cms.yuki.in.th {
	bind 127.0.0.1

	request_body {
		max_size 25MB
	}

	reverse_proxy 127.0.0.1:9567 {
		header_up X-Forwarded-Proto https
		header_up X-Real-IP {http.request.header.Cf-Connecting-Ip}

		transport http {
			dial_timeout 5s
			response_header_timeout 60s
			read_timeout 120s
			write_timeout 120s
		}
	}
}
```

```bash
sudo caddy validate --config /etc/caddy/Caddyfile --adapter caddyfile && sudo systemctl reload caddy
```

This matches the existing vhosts on `rn` (plain HTTP, bound to loopback, TLS at Cloudflare).
To use another domain, change the site address here, `PUBLIC_SERVER_URL`, the Clerk production
domain, and the tunnel hostname.

## 15. Cloudflare Tunnel

The existing tunnel on `rn` is token-managed (`/etc/cloudflared/token`), so add the route in the
dashboard. Do **not** run another cloudflared.

**Zero Trust → Networks → Tunnels → (rn's tunnel) → Public Hostname → Add:**
`cms` . `yuki.in.th` → Service **HTTP** → `localhost:80`

Equivalent `config.yml` ingress, for reference only:

```yaml
- hostname: cms.yuki.in.th
  service: http://localhost:80
```

## 16. API usage examples

```bash
CMS=https://cms.yuki.in.th; KEY=<CMS_API_SECRET>

curl -s -H "Authorization: Bearer $KEY" "$CMS/api/v1/posts?page=1&limit=10"
curl -s -H "Authorization: Bearer $KEY" "$CMS/api/v1/posts/hello-world"
curl -s -H "Authorization: Bearer $KEY" "$CMS/api/v1/posts/hello-world?format=html"
curl -s -H "Authorization: Bearer $KEY" "$CMS/api/v1/posts/featured"
curl -s -H "Authorization: Bearer $KEY" "$CMS/api/v1/posts?q=docker&category=homelab&sort=-publishedAt"
curl -s -H "Authorization: Bearer $KEY" "$CMS/api/v1/categories"
curl -s -H "Authorization: Bearer $KEY" "$CMS/api/v1/tags/typescript"
curl -s -H "Authorization: Bearer $KEY" "$CMS/api/v1/pages/about"
curl -s -H "Authorization: Bearer $KEY" "$CMS/api/v1/media/7"
curl -s "$CMS/api/health"
```

Example response:

```json
{
  "success": true,
  "data": [
    {
      "id": 12,
      "slug": "hello-world",
      "title": "Hello, World!",
      "excerpt": "An example excerpt.",
      "status": "published",
      "publishedAt": "2026-12-11T00:00:00.000Z",
      "updatedAt": "2026-12-11T08:00:00.000Z",
      "readingTime": 5,
      "featured": false,
      "featuredImage": { "id": 7, "url": "https://cms.yuki.in.th/api/media/file/cover-3f9c1a2b4d5e.jpg", "alt": "…", "sizes": { "…": "…" } },
      "author": { "id": 1, "name": "Yuki", "slug": "yuki", "bio": null, "website": null, "avatar": null },
      "categories": [{ "id": 1, "name": "Technology", "slug": "technology", "description": null }],
      "tags": [{ "id": 4, "name": "TypeScript", "slug": "typescript" }],
      "seo": { "title": null, "description": null, "image": null, "canonicalUrl": null }
    }
  ],
  "pagination": { "page": 1, "limit": 10, "totalDocs": 1, "totalPages": 1, "hasNextPage": false, "hasPrevPage": false }
}
```

Full reference, including all parameters, error codes and a TypeScript client: **[docs/API.md](docs/API.md)**.

### Translations (AI)

Posts can be served in more than one language. On **Settings → AI** add one or more
Gemini API keys (stored encrypted, tried in order; a rate-limited or rejected key falls
through to the next), pick the model (default `gemini-4-hydrogen`; the list is loaded
from your key), the language posts are written in, and the languages to translate into.
In a post's **Translations** tab, *Translate* sends the last saved version to Gemini and
stores the result; translations can be edited by hand afterwards and are flagged as
outdated when the post changes. They are included in git backups (`translations/posts.json`).

Request a language with `?locale=`: `GET /api/v1/posts/hello-world?locale=de`. Posts
without that translation come back in the source language; the response then carries
`locale` (the language served) and `locales` (all languages available).

## 17. Content schema

**Posts** (`posts`, drafts + versions + scheduled publishing)

| Field | Type | Notes |
| --- | --- | --- |
| `title` | text, required | ≤ 200 |
| `slug` | text, required, **unique** | Auto from title (Unicode-aware, e.g. Thai preserved), lockable/editable, normalized + validated |
| `excerpt` | textarea | ≤ 500 |
| `featuredImage` | upload → media | |
| `content` | rich text (Lexical) | see features above |
| `seo` | group | `title`, `description`, `image`, `canonicalUrl` (http(s) only) |
| `publishedAt` | date, indexed | Set on first publish; future date = embargo |
| `archived` | checkbox, indexed | Hidden from API, kept in CMS |
| `featured` | checkbox, indexed | `/posts/featured` |
| `author` | relationship → authors | |
| `categories` / `tags` | relationship (many) | |
| `readingTime` | number, read-only | Minutes, from content (220 wpm) |
| `searchText` | hidden | Plain text of content for search |
| `_status` | `draft`/`published` | Payload drafts |
| `createdAt` / `updatedAt` | timestamps | |

The public **status** is derived: `archived` → `archived`, else `_status`.

**Pages** (`pages`): title, slug (unique), summary, heroImage, content, seo, publishedAt, archived. Same
draft/publish workflow.

**Categories**: name, slug (unique), description, plus a join showing their posts. **Tags**: name, slug
(unique), plus a posts join. **Authors**: name, slug, bio, avatar, website.

**Media**: alt (required), caption, credit, file metadata, focal point, sizes `thumbnail` (400×300
WebP), `card` (768w WebP), `large` (1600w WebP), `og` (1200×630 JPEG). Originals are capped at
2560 px and re-encoded, which strips EXIF/GPS. Files live in `./data/media`. To move to S3/R2
later, add `@payloadcms/storage-s3` to `payload.config.ts`. No collection changes are needed.

**Users** (`users`, admins): clerkUserId (unique, immutable), email, name. Created automatically
on first sign-in of an allowlisted Clerk user. Never exposed by the Content API.

Adding a content type: create `src/collections/X.ts`, register it in `payload.config.ts`,
`pnpm generate:types`, `pnpm migrate:create add_x`, add a route plus serializer in
`src/content-api/` if it should be public.

## 18. Backup and restore

```bash
cd ~/containers/_own/cms && ./backup.sh     # → backups/<timestamp>/{database.dump,media.tar.gz,SHA256SUMS}
```

Schedule it nightly with cron, and copy `backups/` off-host. Restore steps (database via
`pg_restore --clean --single-transaction`, media via `tar`) are in
[docs/DEPLOYMENT.md#restore](docs/DEPLOYMENT.md#restore).

## 19. Updates and rollback

```bash
./backup.sh
docker compose pull cms && docker compose up -d cms    # migrations apply on start
```

Prefer pinning `CMS_IMAGE` to a version tag. To roll back, set `CMS_IMAGE` to the previous
`vX.Y.Z` / `sha-…` tag and run `docker compose up -d cms`. If the newer release added migrations,
restore the pre-upgrade backup first. Details: [docs/DEPLOYMENT.md#rolling-back](docs/DEPLOYMENT.md#rolling-back).

## 20. Troubleshooting

| Symptom | Cause / fix |
| --- | --- |
| Container exits immediately; log says `Invalid environment configuration` | Fix the named variable in `.env` |
| `/admin` keeps redirecting to `/sign-in` after signing in | `PUBLIC_SERVER_URL` must exactly match the browser origin (scheme + host). Behind Caddy make sure `header_up X-Forwarded-Proto https` is present. Check that the Clerk production domain is `cms.yuki.in.th` |
| Signed in but "Access denied" | Your Clerk user ID is not in `CLERK_ALLOWED_USER_IDS` (check for typos, then `docker compose up -d cms`) |
| Sign-in widget doesn't render | Wrong `CLERK_PUBLISHABLE_KEY`, or Clerk DNS records (`clerk.cms…`) not verified / proxied (they must be grey-cloud) |
| Saving in the admin fails ("Invalid Server Actions request" or 403) | The browser's `Origin` doesn't match the `Host` the app sees. Behind Caddy keep the original `Host` header (the default) and make `PUBLIC_SERVER_URL` match the browser origin |
| Image upload in the admin fails for large files | Server actions accept at most 50 MB (build-time limit); keep `MEDIA_MAX_FILE_SIZE_MB` below that |
| API returns 401 | Header must be exactly `Authorization: Bearer <key>`. Keys are case-sensitive; check for whitespace/newlines in `.env` |
| API returns 429 | Too many failures from your IP (wait 60 s) or raise `CMS_API_RATE_LIMIT_PER_MINUTE` |
| API returns 400 | Read `error.details`; unknown parameters are rejected on purpose |
| Post missing from API | It's a draft, archived, or `publishedAt` is in the future |
| Upload fails with 413 | Increase `MEDIA_MAX_FILE_SIZE_MB` (and Caddy `request_body max_size`) |
| Upload fails with permission denied | `./data/media` must be owned by `CMS_UID:CMS_GID` (`sudo chown -R 1000:1000 data/media`) |
| `/api/health` returns 503 | Database unreachable: `docker compose ps db`, `docker compose logs db` |
| `docker compose pull` → `denied` | The GHCR package is private and `rn` isn't logged in (§12) |
| Scheduled post didn't publish | Jobs run every minute inside the container; check `docker compose logs cms` for `schedulePublish` |

Logs are structured JSON (pino): `docker compose logs cms | jq -R 'fromjson? | select(.level>=40)'`.
Authorization headers, cookies and API keys are never logged.

## 21. Security model and design decisions

- **Clerk via Payload's custom auth strategy.** No official Clerk–Payload integration exists, so
  the documented `auth.strategies` API is used with `disableLocalStrategy: true`. The strategy
  verifies the Clerk session cookie with `@clerk/backend`'s `authenticateRequest` (signature,
  expiry, `azp` = CMS origin). Bearer tokens are deliberately ignored for admin auth, which keeps
  API keys and sessions separate.
- **Allowlist by user ID from the environment.** It cannot be changed from inside the app, and it
  is checked in the strategy, again in `access.admin`, and in `proxy.ts`.
- **Default-deny access control.** Every collection requires an admin for every operation,
  including reads. The website never uses Payload REST.
- **CSRF.** Clerk cookies are SameSite=Lax. Admin writes go through Next.js server actions, which
  reject requests whose `Origin` differs from `Host`; Payload REST writes additionally require
  `Origin` to equal `PUBLIC_SERVER_URL`.
- **Server actions are endpoints.** Each one authenticates and checks the allowlist itself and
  validates every argument with Zod; page-level checks are not relied upon. An integration test
  calls every action family signed out, as a non-allowlisted user, and as the admin.
- **Content API isolation.** It lives in a separate router (`src/content-api`) that reads through
  the Local API with server-defined publication filters and whitelist serializers. It is a
  catch-all, so unknown `/api/v1` paths can't fall through to Payload REST.
- **API keys.** SHA-256 digests compared with `timingSafeEqual` across all keys (no early exit),
  header-only, rotation via lists, brute-force lockout, never logged.
- **Uploads.** Raster images only (no SVG), MIME allowlist plus content sniffing, size limit
  enforced for all upload paths, randomized filenames, metadata stripped, path traversal
  guarded by Payload.
- **Rich text output.** Internal links to unpublished documents are reduced to `null`, upload
  nodes are re-serialized, link URLs are restricted to http/https/mailto/tel at save time, and
  HTML rendering escapes all text and URLs.
- **Errors.** Clients get generic messages; details go to server logs only.
- **Container.** Non-root, read-only root filesystem, all capabilities dropped,
  `no-new-privileges`, PID/memory/CPU limits, loopback-only port, no Docker socket, and a
  database on an internal network.
- **Headers.** `nosniff`, `X-Frame-Options: SAMEORIGIN`, `frame-ancestors 'self'`, HSTS,
  `Referrer-Policy`, `Permissions-Policy`, `noindex`, no `X-Powered-By`. A script-src CSP is
  not set, because Next.js and Clerk rely on inline and remote scripts.
- **Draft vs published.** Payload drafts keep the last published version in the main table while
  newer edits live in versions. The API always reads the main table, so unpublished edits never
  leak.
- **Single instance.** The rate limiter is in-memory. That's adequate for one container, and the
  interface allows swapping in Redis if the app is ever scaled out.

### Known limitations

- **Clerk cannot be fully exercised offline.** Automated tests verify real JWT validation with a
  locally generated key (Clerk's networkless `jwtKey` mode), but the hosted sign-in UI and
  Clerk's handshake/refresh flow need a real Clerk instance. Verify them once manually after
  deploying (§8 of DEPLOYMENT.md).
- **Public media files.** Image URLs are public, as they must be for the website to embed them,
  including images attached only to drafts. Randomized filenames make them unguessable but not
  secret.
- **Search** uses case-insensitive substring matching (PostgreSQL `ILIKE`), which suits a
  personal blog. For large archives, add a `tsvector` index in a migration.
- **The rate limiter is per process.** Counts reset on restart.
- **Dependency overrides.** `package.json` → `pnpm.overrides` pins `happy-dom` (21.0.4) and
  `dompurify` (3.5.1) above the versions Payload's dependencies request, to close published
  high-severity advisories. Remove each override once Payload ships the fixed version. One
  moderate advisory remains: esbuild's dev server, which drizzle-kit pulls in. That dev server never runs
  in this application.
