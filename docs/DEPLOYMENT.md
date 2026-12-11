# Deployment: homelab host `rn`

```
Internet ──HTTPS──▶ Cloudflare (DNS, TLS, Zero Trust)
                       │  existing cloudflared tunnel (systemd, token-managed)
                       ▼
                 Caddy on rn  (http://cms.yuki.in.th, bound to 127.0.0.1:80)
                       │  reverse_proxy 127.0.0.1:3070
                       ▼
          personal-cms container  (published on 127.0.0.1:3070 only)
                       │  internal Docker network "backend" (no internet route)
                       ▼
               PostgreSQL 18 container (no published port)
```

What the server needs: Docker + Compose, the existing Caddy and cloudflared, and two files:
`compose.yaml` and `.env`. No Node.js, pnpm or source code. The image is built by GitHub
Actions and pulled from GHCR.

Existing setup on `rn`, as inspected:

- **Caddy** runs as a systemd service with `/etc/caddy/Caddyfile`. Each site is a plain-HTTP
  vhost (`http://<name>.yuki.in.th`) bound to `127.0.0.1` and proxying to a loopback port.
- **cloudflared** runs as a systemd service using a **token** (`/etc/cloudflared/token`),
  so the tunnel's ingress rules are managed in the Cloudflare Zero Trust dashboard, not in a
  local `config.yml`.
- Apps publish ports on `127.0.0.1:<port>`. Port **3070** is free and used here.

Nothing below replaces existing configuration. Caddy gets one appended site block, and the
existing tunnel gets one additional public hostname.

---

## 1. One-time: Clerk

See the README section [Clerk configuration](../README.md#5-clerk-configuration). You need a
**production** Clerk instance for `cms.yuki.in.th` (keys `pk_live_…`/`sk_live_…`), sign-ups
restricted, and your Clerk user ID for `CLERK_ALLOWED_USER_IDS`.

## 2. One-time: GHCR access

If the package `ghcr.io/tsundereyuki/personal-cms` is **public**, skip this step.

If it is **private**, create a classic Personal Access Token with only the `read:packages`
scope (GitHub → Settings → Developer settings → Personal access tokens), then on `rn`:

```bash
echo '<PAT>' | docker login ghcr.io -u tsundereyuki --password-stdin
```

Docker stores the credential in `~/.docker/config.json` for the `rinne` user. Run all
`docker compose` commands below as that user. A fine-grained token cannot be used, because GHCR
only accepts classic PATs for `docker login`.

## 3. Create the deployment directory

```bash
mkdir -p ~/containers/personal-cms/data/{media,postgres}
cd ~/containers/personal-cms
```

Create `data/media` yourself, as shown above, **before** the first start. If Docker creates it,
the directory is owned by root and the non-root app cannot write uploads.

Fetch `compose.yaml`, `.env.example` and the backup script from the repository (replace
`main` with a tag to pin a version):

```bash
REPO=https://raw.githubusercontent.com/tsundereyuki/personal-cms/main
curl -fsSLO "$REPO/compose.yaml"
curl -fsSLo .env.example "$REPO/.env.example"
curl -fsSLo backup.sh "$REPO/scripts/backup.sh" && chmod +x backup.sh
```

If the repository is private, copy the files with `scp` from a checkout instead:

```bash
scp compose.yaml .env.example scripts/backup.sh rn:~/containers/personal-cms/
```

## 4. Configure `.env`

```bash
cp .env.example .env
chmod 600 .env
gen() { openssl rand -base64 48 | tr -d '\n/+=' | cut -c1-48; }
sed -i "s|^PAYLOAD_SECRET=.*|PAYLOAD_SECRET=$(gen)|" .env
sed -i "s|^POSTGRES_PASSWORD=.*|POSTGRES_PASSWORD=$(openssl rand -hex 24)|" .env
sed -i "s|^CMS_API_SECRETS=.*|CMS_API_SECRETS=$(gen)|" .env
sed -i "s|^CMS_UID=.*|CMS_UID=$(id -u)|; s|^CMS_GID=.*|CMS_GID=$(id -g)|" .env
nano .env   # fill CLERK_PUBLISHABLE_KEY, CLERK_SECRET_KEY, CLERK_ALLOWED_USER_IDS (and CLERK_JWT_KEY)
```

Copy the generated `CMS_API_SECRETS` value into your website's server-side environment.

The container refuses to start if anything required is missing or malformed. The startup log
names the offending variable but never prints its value.

## 5. Start the stack

```bash
cd ~/containers/personal-cms
docker compose pull
docker compose up -d
docker compose ps            # both services should become "healthy"
docker compose logs -f cms   # look for "Payload initialized; migrations applied"
curl -s http://127.0.0.1:3070/api/health   # {"status":"ok","checks":{"database":"ok"},...}
```

On first start the CMS applies all database migrations automatically. On later starts only
new migrations run. Migrations never drop or recreate the database.

## 6. Caddy: add the site block

Append the block from [`deploy/Caddyfile.cms`](../deploy/Caddyfile.cms) to the existing file.
Don't replace the file.

```bash
sudo cp /etc/caddy/Caddyfile /etc/caddy/Caddyfile.bak.$(date +%F)
sudo tee -a /etc/caddy/Caddyfile >/dev/null <<'EOF'

# Personal CMS
http://cms.yuki.in.th {
	bind 127.0.0.1

	# Media uploads: matches MEDIA_MAX_FILE_SIZE_MB plus multipart overhead.
	request_body {
		max_size 25MB
	}

	reverse_proxy 127.0.0.1:3070 {
		# Traffic only ever arrives through Cloudflare over HTTPS.
		header_up X-Forwarded-Proto https
		# Real client IP for the Content API rate limiter.
		header_up X-Real-IP {http.request.header.Cf-Connecting-Ip}

		transport http {
			dial_timeout 5s
			response_header_timeout 60s
			read_timeout 120s
			write_timeout 120s
		}
	}
}
EOF
sudo caddy validate --config /etc/caddy/Caddyfile --adapter caddyfile
sudo systemctl reload caddy
curl -s -H 'Host: cms.yuki.in.th' http://127.0.0.1/api/health
```

Notes:

- `X-Forwarded-Proto https` is required: Caddy itself receives plain HTTP from cloudflared, but the
  public URL is HTTPS. Clerk's redirects and origin checks depend on it.
- WebSockets need no extra configuration. Caddy proxies upgrades automatically, and the CMS
  does not use them today.
- `request_body max_size` should stay above `MEDIA_MAX_FILE_SIZE_MB`. The app enforces the
  exact limit itself.
- Cloudflare's free plan caps request bodies at 100 MB, which is well above the defaults.

## 7. Cloudflare Tunnel: route the hostname

The tunnel on `rn` is **token-managed**, so routes are configured in the dashboard. Do not
create a second cloudflared instance and don't add a local `config.yml`.

1. Cloudflare dashboard → **Zero Trust** → **Networks** → **Tunnels** → select the tunnel
   running on `rn` → **Public Hostname** (or **Published application routes**) → **Add**.
2. Configure it:
   - **Subdomain:** `cms` · **Domain:** `yuki.in.th`
   - **Service:** `HTTP` · **URL:** `localhost:80`, the same Caddy endpoint your other hostnames use
   - **Additional application settings → HTTP Settings → HTTP Host Header:** leave empty.
     The original `Host: cms.yuki.in.th` is forwarded, which is what Caddy matches on.
3. Save. Cloudflare creates the proxied `CNAME cms → <tunnel-id>.cfargotunnel.com` DNS record
   automatically.

For reference, the equivalent locally managed ingress rule would be:

```yaml
ingress:
  - hostname: cms.yuki.in.th
    service: http://localhost:80
  # ... existing rules ...
  - service: http_status:404
```

Recommended Cloudflare settings for this hostname:

- **SSL/TLS** mode "Full" isn't required, since the tunnel is already encrypted end to end;
  keep **Always Use HTTPS** on.
- **Caching:** the defaults are fine. API responses are `private`, admin pages are dynamic,
  and `/api/media/file/*` images may be cached by Cloudflare.
- **Optional extra layer:** a Cloudflare Access application on `cms.yuki.in.th/admin*` only.
  Never put it on `/api/v1/*`, which your website calls with its API key.

## 8. Verify end to end

```bash
curl -s https://cms.yuki.in.th/api/health
curl -s -o /dev/null -w '%{http_code}\n' https://cms.yuki.in.th/api/v1/posts          # 401
curl -s -H "Authorization: Bearer $KEY" https://cms.yuki.in.th/api/v1/posts | jq .success   # true
curl -s -o /dev/null -w '%{http_code}\n' https://cms.yuki.in.th/api/posts             # 403
curl -sI https://cms.yuki.in.th/admin | grep -i location                                # → /sign-in
```

Then open `https://cms.yuki.in.th/admin` in a browser, sign in with your Clerk account, and
confirm the dashboard loads. Signing in with any other Clerk account must land on
"Access denied".

From another machine on your LAN, `curl http://rn:3070` must fail, because the port is loopback-only.

---

## Updating

```bash
cd ~/containers/personal-cms
./backup.sh                        # always back up before upgrading
docker compose pull cms
docker compose up -d cms           # migrations run automatically on start
docker compose logs -f cms
docker image prune -f
```

To pin versions, set `CMS_IMAGE=ghcr.io/tsundereyuki/personal-cms:v1.2.0` in `.env`
(recommended) and change it deliberately for each upgrade.

## Rolling back

1. Find the previous tag (`v1.1.0` or `sha-abc1234`) in GHCR or in the GitHub Actions run summary.
2. If the newer version **did not** add migrations, set `CMS_IMAGE` to the old tag and run
   `docker compose up -d cms`.
3. If it **did** add migrations, the old code may not understand the new schema. Restore the
   pre-upgrade backup, then start the old image:

```bash
docker compose stop cms
# restore database (see "Restore" below), then:
sed -i 's|^CMS_IMAGE=.*|CMS_IMAGE=ghcr.io/tsundereyuki/personal-cms:v1.1.0|' .env
docker compose up -d cms
```

The release notes / commit history show whether a release contains a new file in `src/migrations/`.

---

## Backups

`./backup.sh` writes `backups/<UTC timestamp>/` containing:

- `database.dump`: `pg_dump` custom format, compressed, taken live and consistent
- `media.tar.gz`: all uploaded files
- `SHA256SUMS`

It verifies the dump with `pg_restore --list` and prunes backups older than `KEEP_DAYS` (default 14).

Schedule it daily with a user crontab (`crontab -e`):

```
17 3 * * * cd /home/rinne/containers/personal-cms && ./backup.sh >> backups/backup.log 2>&1
```

Copy `backups/` off the host as well, for example with restic, rclone to R2/B2, or your NAS. A
backup that lives only on `rn` does not protect against disk loss.

## Restore

```bash
cd ~/containers/personal-cms
B=backups/20261211T031700Z          # the backup to restore
( cd "$B" && sha256sum -c SHA256SUMS )

docker compose stop cms

# Database: drop and recreate the schema contents from the dump
set -a; . ./.env; set +a
docker compose exec -T db pg_restore -U "$POSTGRES_USER" -d "$POSTGRES_DB" \
  --clean --if-exists --no-owner --single-transaction < "$B/database.dump"

# Media
mv data/media "data/media.before-restore.$(date +%s)"
mkdir -p data/media && tar -C data -xzf "$B/media.tar.gz"

docker compose start cms
curl -s http://127.0.0.1:3070/api/health
```

Restoring onto a fresh machine follows the same steps after section 5 (`docker compose up -d db`
first, then restore, then start `cms`).

## Upgrading PostgreSQL major versions

Data directories are not compatible across major versions. Back up, then stop the stack. Move
`data/postgres` aside, change the `db` image tag, start `db` alone (`docker compose up -d db`),
restore with the `pg_restore` command above, and start `cms`.

---

## Operations cheat sheet

```bash
docker compose ps                         # status + health
docker compose logs -f --since 10m cms    # JSON logs (pino); pipe through `jq` if you like
docker compose exec db psql -U cms cms    # SQL shell (local only)
docker compose restart cms                # after editing .env
docker stats personal-cms-cms-1 personal-cms-db-1
```

### Rotating secrets

| Secret | How |
| --- | --- |
| `CMS_API_SECRETS` | Append new key → restart CMS → update website → remove old key → restart. See [API.md](API.md#rotating-a-key-zero-downtime). |
| `CLERK_SECRET_KEY` | Create a new key in Clerk → update `.env` → `docker compose up -d cms` → revoke the old key in Clerk. |
| `PAYLOAD_SECRET` | Change and restart. This only invalidates Payload-internal tokens; admin sign-in is unaffected. |
| `POSTGRES_PASSWORD` | `docker compose exec db psql -U cms -c "ALTER USER cms PASSWORD '<new>'"`, update `.env`, then `docker compose up -d`. |

### Adding or removing an admin

Edit `CLERK_ALLOWED_USER_IDS` and run `docker compose up -d cms`. Removal takes effect on the
very next request. The user's Payload record stays, so you can delete it from **Settings → Admins**
if you wish.
