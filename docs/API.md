# Content API (v1)

Read-only HTTP API that your website uses to fetch published content.

- **Base URL:** `https://cms.yuki.in.th/api/v1`
- **Format:** JSON (`application/json; charset=utf-8`)
- **Methods:** `GET` and `HEAD` only. Every other method returns `405`.
- **Versioning:** breaking changes will ship under a new prefix (`/api/v2`); `/api/v1` stays stable.

> Payload's REST API under `/api/<collection>` is also mounted (the admin UI itself uses
> server actions). That API is **not** for your website: it requires an admin Clerk session and
> rejects API keys.

---

## Authentication

Every endpoint requires a bearer secret:

```
Authorization: Bearer <CMS_API_SECRET>
```

| Key type | Env var | Grants |
| --- | --- | --- |
| Read key | `CMS_API_SECRETS` | Published content only |
| Preview key (optional) | `CMS_API_PREVIEW_SECRETS` | Everything a read key can do, plus `?preview=true` on single-item endpoints to see drafts |

- Secrets are compared in constant time; several may be active at once (comma-separated) for rotation.
- The key is accepted **only** in the `Authorization` header (never in the query string).
- Keep keys server-side. Never ship them to browsers: call the API from your website's server, build step or edge function.
- No key, a malformed header or an unknown key returns `401` with `WWW-Authenticate: Bearer`.
- After `CMS_API_AUTH_FAILURES_PER_MINUTE` failures (default 20) from one client IP, that IP receives `429` for the rest of the minute, even with a valid key.

### Generating a key

```bash
openssl rand -base64 48 | tr -d '\n/+=' | cut -c1-48
# or
node -e "console.log(require('crypto').randomBytes(32).toString('base64url'))"
```

### Rotating a key (zero downtime)

1. Generate a new key and **append** it: `CMS_API_SECRETS=<old>,<new>`; restart the CMS (`docker compose up -d`).
2. Deploy your website with the new key.
3. Remove the old key: `CMS_API_SECRETS=<new>`; restart the CMS.

---

## Publication rules

Public endpoints return a document only if **all** of these are true:

1. It is published (`_status = published` in Payload).
2. It is not archived.
3. Its `publishedAt` is in the past (a future date acts as an embargo).

These rules are applied on the server and cannot be widened by any query parameter.
Unknown parameters (`status`, `draft`, `where`, …) are rejected with `400`, so a request
can never silently appear to have succeeded. When a published post has newer unpublished
edits, the API keeps serving the **published** version.

---

## Response format

### Success: list

```json
{
  "success": true,
  "data": [ ... ],
  "pagination": {
    "page": 1,
    "limit": 10,
    "totalDocs": 42,
    "totalPages": 5,
    "hasNextPage": true,
    "hasPrevPage": false
  }
}
```

### Success: single item

```json
{ "success": true, "data": { ... } }
```

### Error

```json
{
  "success": false,
  "error": {
    "code": "BAD_REQUEST",
    "message": "Invalid query parameters",
    "details": [{ "parameter": "limit", "message": "Too big: expected number to be <=100" }]
  }
}
```

| HTTP | `code` | When |
| --- | --- | --- |
| 400 | `BAD_REQUEST` | Invalid/unknown query parameter, repeated parameter, malformed slug or id |
| 401 | `UNAUTHORIZED` | Missing, malformed or invalid API key |
| 403 | `FORBIDDEN` | `?preview=true` used with a non-preview key |
| 404 | `NOT_FOUND` | Unknown endpoint, or the document does not exist / is not public |
| 405 | `METHOD_NOT_ALLOWED` | Any method other than GET/HEAD (header `Allow: GET, HEAD`) |
| 429 | `RATE_LIMITED` | Too many requests or failed auth attempts (header `Retry-After`) |
| 500 | `INTERNAL_ERROR` | Unexpected server error (details are logged server-side, never returned) |

---

## Caching

- Successful responses carry `Cache-Control: private, max-age=<CMS_API_CACHE_MAX_AGE>, stale-while-revalidate=<5×>`
  (default `max-age=60`), a weak `ETag`, and `Vary: Authorization`.
- Send `If-None-Match: <etag>` to get `304 Not Modified` with an empty body when nothing changed.
- Errors and preview responses are `no-store`/uncached.
- Responses are `private`: shared caches and CDNs will not store them.

## Rate limiting

`CMS_API_RATE_LIMIT_PER_MINUTE` requests per client IP per minute (default 600).
Successful responses include `X-RateLimit-Limit` and `X-RateLimit-Remaining`.

---

## Endpoints

### `GET /posts`

Published posts, newest first.

| Parameter | Type | Default | Notes |
| --- | --- | --- | --- |
| `page` | integer ≥ 1 | `1` | |
| `limit` | 1–100 | `10` | |
| `sort` | `publishedAt`, `-publishedAt`, `title`, `-title`, `updatedAt`, `-updatedAt`, `createdAt`, `-createdAt` | `-publishedAt` | `-` = descending |
| `q` | string (1–100) | | Case-insensitive search in title, excerpt and body text; all words must match |
| `category` | slug | | Only posts in this category |
| `tag` | slug | | Only posts with this tag |
| `featured` | `true`/`false` | | |
| `fields` | comma list | summary | See [field selection](#field-selection) |
| `format` | `json`, `html`, `both` | `json` | Body format when `content`/`contentHtml` is selected |

List items include summary fields by default (no body). Add `fields=...,content` to include it.

### `GET /posts/featured`

Same as `/posts` with `featured=true` forced; default `limit` is 5.

### `GET /posts/:slug`

A single published post with body content.

| Parameter | Notes |
| --- | --- |
| `fields` | Field selection |
| `format` | `json` (Lexical JSON in `content`), `html` (rendered HTML in `contentHtml`), `both` |
| `preview` | `true` to fetch the latest draft. Requires a **preview key**; response is uncached |

### `GET /pages`

Published pages (summaries, for sitemaps and navigation). `page`, `limit` (default 50), `sort` (`title`, `-title`, `updatedAt`, `-updatedAt`, `publishedAt`, `-publishedAt`; default `title`).

### `GET /pages/:slug`

A single published page. Supports `format` and `preview` like posts.

### `GET /categories` · `GET /tags`

All categories/tags. `page`, `limit` (default 100), `sort` (`name`, `-name`, `createdAt`, `-createdAt`; default `name`).

### `GET /categories/:slug` · `GET /tags/:slug`

A single category/tag. To list its posts use `GET /posts?category=<slug>` / `?tag=<slug>`.

### `GET /media/:id`

Metadata and URLs for one media item (`id` is a positive integer).

---

## Schemas

### Post

```jsonc
{
  "id": 12,
  "slug": "hello-world",
  "title": "Hello, World!",
  "excerpt": "Short summary",
  "status": "published",
  "publishedAt": "2026-12-11T00:00:00.000Z",
  "createdAt": "2026-12-10T09:00:00.000Z",     // detail only (or via fields)
  "updatedAt": "2026-12-11T08:00:00.000Z",
  "readingTime": 5,                             // minutes
  "featured": false,
  "featuredImage": Media | null,
  "author": Author | null,
  "categories": [Category],
  "tags": [Tag],
  "seo": {
    "title": "SEO title" | null,
    "description": "SEO description" | null,
    "image": Media | null,
    "canonicalUrl": "https://..." | null
  },
  "content": { "root": { ... } },               // Lexical JSON (format=json|both)
  "contentHtml": "<h2>...</h2><p>...</p>"        // rendered HTML (format=html|both)
}
```

Fallbacks are the consumer's choice: e.g. use `seo.title ?? title`, `seo.description ?? excerpt`, `seo.image ?? featuredImage`.

### Page

```jsonc
{
  "id": 3, "slug": "about", "title": "About", "summary": "..." | null,
  "status": "published", "publishedAt": "...", "createdAt": "...", "updatedAt": "...",
  "heroImage": Media | null,
  "content": { ... }, "contentHtml": "...",
  "seo": { "title": null, "description": null, "image": null, "canonicalUrl": null }
}
```

`GET /pages` items contain only `id, slug, title, summary, publishedAt, updatedAt`.

### Media

```jsonc
{
  "id": 7,
  "url": "https://cms.yuki.in.th/api/media/file/cover-3f9c1a2b4d5e.jpg",
  "alt": "Description for screen readers",
  "caption": null, "credit": null,
  "filename": "cover-3f9c1a2b4d5e.jpg",
  "mimeType": "image/jpeg", "filesize": 183422,
  "width": 2400, "height": 1600,
  "focalX": 50, "focalY": 50,
  "sizes": {
    "thumbnail": { "url": "...", "width": 400,  "height": 300, "mimeType": "image/webp", "filesize": 9120, "filename": "..." },
    "card":      { "url": "...", "width": 768,  "height": 512, "mimeType": "image/webp", ... },
    "large":     { "url": "...", "width": 1600, "height": 1067, "mimeType": "image/webp", ... },
    "og":        { "url": "...", "width": 1200, "height": 630, "mimeType": "image/jpeg", ... }
  },
  "updatedAt": "..."
}
```

A size is omitted when the original is smaller than it (images are never upscaled).
**Image files are public URLs** so browsers can load them without the API key; file names
contain a random component so unpublished images cannot be guessed.

### Category · Tag · Author

```jsonc
{ "id": 1, "name": "Technology", "slug": "technology", "description": "..." | null }   // Category
{ "id": 4, "name": "TypeScript", "slug": "typescript" }                                // Tag
{ "id": 1, "name": "Yuki", "slug": "yuki", "bio": "..." | null, "website": "..." | null, "avatar": Media | null } // Author
```

### Rich text (Lexical JSON)

`content` is Payload's Lexical editor state. Node types you will encounter:
`paragraph`, `heading` (`tag`: h2–h4), `text` (with `format` bit flags), `link`/`autolink`,
`list`/`listitem`, `quote`, `horizontalrule`, `upload` (`value` is a **Media** object),
and `block` with `fields.blockType: "code"` (`fields.code`, `fields.language`).

Internal links (`fields.linkType: "internal"`) are reduced to
`fields.doc = { relationTo: "posts" | "pages", value: { slug } | null }`; `value` is `null`
when the linked document is not public.

If you'd rather not render Lexical yourself, request `format=html`. The HTML is generated
server-side with all text and URLs escaped. Internal links are rendered as `/posts/<slug>`
for posts and `/<slug>` for pages.

---

## Field selection

`fields` accepts a comma-separated subset of:

`title, excerpt, content, contentHtml, status, publishedAt, createdAt, updatedAt, readingTime, featured, featuredImage, author, categories, tags, seo`

`id` and `slug` are always included. Default for lists: everything except `content`,
`contentHtml` and `createdAt`; default for a single post: everything.

---

## Examples

```bash
export CMS=https://cms.yuki.in.th
export KEY=...   # CMS_API_SECRETS value

# Latest 10 posts
curl -s -H "Authorization: Bearer $KEY" "$CMS/api/v1/posts" | jq

# Page 2, 5 per page, oldest first
curl -s -H "Authorization: Bearer $KEY" "$CMS/api/v1/posts?page=2&limit=5&sort=publishedAt"

# Search + filter
curl -s -H "Authorization: Bearer $KEY" "$CMS/api/v1/posts?q=docker&category=technology&tag=homelab"

# Titles and slugs only (e.g. for a sitemap)
curl -s -H "Authorization: Bearer $KEY" "$CMS/api/v1/posts?limit=100&fields=title,updatedAt"

# One post with rendered HTML
curl -s -H "Authorization: Bearer $KEY" "$CMS/api/v1/posts/hello-world?format=html"

# Draft preview (preview key)
curl -s -H "Authorization: Bearer $PREVIEW_KEY" "$CMS/api/v1/posts/my-draft?preview=true"

# Conditional request
ETAG=$(curl -sI -H "Authorization: Bearer $KEY" "$CMS/api/v1/posts" | awk -F': ' 'tolower($1)=="etag"{print $2}' | tr -d '\r')
curl -s -o /dev/null -w '%{http_code}\n' -H "Authorization: Bearer $KEY" -H "If-None-Match: $ETAG" "$CMS/api/v1/posts"   # 304

# Pages, categories, tags, media
curl -s -H "Authorization: Bearer $KEY" "$CMS/api/v1/pages/about"
curl -s -H "Authorization: Bearer $KEY" "$CMS/api/v1/categories"
curl -s -H "Authorization: Bearer $KEY" "$CMS/api/v1/tags/typescript"
curl -s -H "Authorization: Bearer $KEY" "$CMS/api/v1/media/7"
```

### TypeScript client sketch (server-side only)

```ts
const CMS_URL = process.env.CMS_URL!            // https://cms.yuki.in.th
const CMS_API_SECRET = process.env.CMS_API_SECRET! // never NEXT_PUBLIC_*

export async function cms<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${CMS_URL}/api/v1/${path}`, {
    ...init,
    headers: { Authorization: `Bearer ${CMS_API_SECRET}`, ...init?.headers },
  })
  const body = await res.json()
  if (!res.ok || !body.success) throw new Error(`${res.status} ${body.error?.code}: ${body.error?.message}`)
  return body as T
}

const { data: posts, pagination } = await cms<{ data: Post[]; pagination: Pagination }>('posts?limit=10')
```

## Health check (no key required)

`GET /api/health` → `200 {"status":"ok","checks":{"database":"ok"},...}` or `503` with `"status":"degraded"`.
It reveals no versions, hostnames or error details.
