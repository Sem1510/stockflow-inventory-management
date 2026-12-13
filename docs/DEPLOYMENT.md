# StockFlow Production Deployment Guide

## Railway · kind-spirit / production

Use the existing MySQL service and the GitHub repository `stockflow-inventory-management`. The intended topology is public HTTPS → Frontend Nginx → private Backend → private MySQL. The settings below describe the deployment target. They have not been applied to Railway.

**Before pushing** check automatic deploys on every GitHub-connected service. A push to a watched branch can trigger a deployment. Pause automatic deployments first if the release should be manual. Do not change live variables until ready to review and deploy the changes.

### Service settings

| Railway setting | Backend | Frontend |
| --- | --- | --- |
| Root Directory | `/backend` | `/frontend` |
| Custom Config File (repository absolute) | `/backend/railway.toml` | `/frontend/railway.toml` |
| Builder | Dockerfile | Dockerfile |
| Dockerfile path within build context | `Dockerfile.railway` | `Dockerfile.railway` |
| Build command override | Empty | Empty |
| Start command override | Empty, use image CMD | Empty, use image CMD |
| Pre-deploy command | `python manage.py migrate --noinput --settings=config.settings.railway` | Empty |
| Health path and timeout | `/api/v1/health/`, 120 seconds | `/healthz`, 60 seconds |
| PORT | `8000` | `8080` |
| Public Networking | No domain or TCP proxy | One HTTPS domain, target 8080 |
| Replicas | 1 | 1 |

The [backend config](../backend/railway.toml) and [frontend config](../frontend/railway.toml) specify Dockerfile paths and probes. Railway resolves the [config file path from the repository root](https://docs.railway.com/guides/monorepo). If using dashboard settings instead of a config file, set `RAILWAY_DOCKERFILE_PATH=Dockerfile.railway` on each service and enter the table's pre-deploy and health settings. Do not schedule migrations twice. Leave the original Compose Dockerfiles unchanged.

Keep the MySQL service in the same environment. Verify that no public domain or TCP proxy remains on MySQL or Backend before release. Confirm private connectivity before removing any existing route used by another client.

### Variables

Replace `<public-host>` below with the exact Frontend hostname, without a scheme, slash or path. Use literal values for the public host to avoid circular service dependencies. Preserve existing secrets in Railway. The examples assume services named `Backend` and `MySQL`. Match the service names in Railway's variable picker if they differ.

**Backend only**

| Key | Value |
| --- | --- |
| `DJANGO_SETTINGS_MODULE` | `config.settings.railway` |
| `DJANGO_DEBUG` | `False` |
| `DJANGO_SECRET_KEY` | Existing private, stable, high-entropy secret |
| `DJANGO_ALLOWED_HOSTS` | `<public-host>,${{RAILWAY_PRIVATE_DOMAIN}}` |
| `CSRF_TRUSTED_ORIGINS` | `https://<public-host>` |
| `CORS_ALLOWED_ORIGINS` | `https://<public-host>` |
| `FRONTEND_BASE_URL` | `https://<public-host>` |
| `SECURE_SSL_REDIRECT` | `True`, enforced for Railway |
| `DB_HOST` | `${{MySQL.RAILWAY_PRIVATE_DOMAIN}}` |
| `DB_PORT` | `3306`, the internal MySQL port |
| `DB_NAME` | `railway` |
| `DB_USER` and `DB_PASSWORD` | Keep the existing dedicated application credentials in Backend secrets. Never substitute the MySQL root account. |
| `PORT` | `8000` |

**Frontend only** set `PORT=8080` and `BACKEND_HOST=${{Backend.RAILWAY_PRIVATE_DOMAIN}}`. This is a bare hostname like `backend.railway.internal`, without scheme or port. Keep DB credentials, Django keys and private values out of the frontend and all `VITE_` variables. No public API base URL is needed.

### Build and release

1. Backend uses [Dockerfile.railway](../backend/Dockerfile.railway) with Python 3.12 and production requirements only. Static collection runs with network disabled and a process-only random key. No database connection or Railway secret is needed in the image build.
2. Before the first release, verify a recoverable backup, schema privileges for Django migrations, InnoDB and `utf8mb4_unicode_ci` on the target schema. The reported existing server is MySQL 9.7.4. Local MySQL 8 results do not validate that server. In a private Backend shell with the intended release image, inspect `python manage.py check --deploy` and `python manage.py migrate --plan` when available. The [Railway pre-deploy step](https://docs.railway.com/deployments/pre-deploy-command) runs the migration once per deployment before startup. Investigate any failure before retrying. Never reset, fake or seed the production database.
3. Backend starts as an unprivileged user with `gunicorn config.wsgi:application --bind '[::]:8000' --workers 1 --threads 2 --timeout 60 --error-logfile -`. The IPv6 wildcard accepts private IPv6 and IPv4-mapped connections on dual-stack Linux. The [Railway health hostname](https://docs.railway.com/deployments/healthchecks) is added in settings. Only the exact health path permits plain HTTP. A successful database probe returns 200 and a failed probe returns 503.
4. Frontend uses [Dockerfile.railway](../frontend/Dockerfile.railway) and starts with `nginx -g 'daemon off;'`. The official image renders the [template](../frontend/nginx.railway.conf.template) at startup using its local DNS resolvers. Keep its entrypoint enabled. Nginx serves React routes, proxies `/api/`, `/static/` and `/media/` through [private DNS](https://docs.railway.com/networking/private-networking), and blocks public Django admin access. It preserves the public host and the [edge HTTPS scheme](https://docs.railway.com/networking/public-networking/specs-and-limits). Keep session and CSRF cookies secure. Never resolve a redirect loop by disabling HTTPS.
5. After an approved deployment, check `https://<public-host>/healthz` and `https://<public-host>/api/v1/health/` separately. Verify login, CSRF-protected writes, dashboard refresh, a direct React route and invoice PDF download. If a rollout fails, inspect the failed stage and migration history before reverting images. Reverting an image does not undo database changes.

### Uploads without new resources

Container files do not survive replacement. With no existing writable [volume](https://docs.railway.com/guides/volumes) mounted at `/app/media`, Railway settings reject new product images, logos and receipt attachments with a validation message. Save records without attachments. CSV imports and on-demand invoice PDFs do not require a media volume.

If a suitable persistent mount is already available, it must belong to Backend, be writable by the image's `stockflow` user, and expose Railway's automatic `RAILWAY_VOLUME_MOUNT_PATH=/app/media`. Do not fake this variable or reuse MySQL's data volume. Back up uploads separately. Django checks the active business and record before serving a file. Expense receipts also require expense access and download as attachments. No storage service, subscription upgrade or demo password is required for the default setup.

---

## Docker Compose production guide

This guide describes how to deploy **StockFlow — Smart Inventory & Billing Management System** in production using Docker Compose, Gunicorn, Nginx (same-origin reverse proxy), MySQL 8.0 (InnoDB), persistent volumes, and TLS/HTTPS termination.

---

## 1. Architecture Overview

- **Public Edge / TLS Terminator:** Reverse proxy (Caddy, Nginx with Certbot/Let's Encrypt, or a managed cloud load balancer) terminating HTTPS (`443`) and forwarding traffic over HTTP to `frontend` (`stockflow_web_prod`).
- **Same-Origin Web Container (`frontend`):** Nginx (`nginx:1.27-alpine`) serving the compiled React/Vite bundle (`/`) and proxying `/api/`, `/admin/`, `/static/`, and `/media/` to `backend:8000`. Same-origin serving keeps HttpOnly session cookies and CSRF protection seamless without cross-site cookie issues.
- **Application Container (`backend`):** Django 5.2 + DRF served by Gunicorn WSGI (`config.settings.production`, `DEBUG=False`) with WhiteNoise serving static assets and `/app/media` mounted on a persistent Docker volume.
- **Database Container (`mysql`):** MySQL 8.0 (`utf8mb4_unicode_ci`, InnoDB) bound strictly to the internal Docker network (`expose: ["3306"]` — **never** published to the public internet).

---

## 2. Environment Configuration

Copy `.env.example` to `.env` on the production server (never commit `.env` to Git):

```bash
cp .env.example .env
chmod 600 .env
```

Set strong production values in `.env`:

```env
DJANGO_SECRET_KEY=<generate-64-char-random-secret>
DJANGO_DEBUG=False
DJANGO_ALLOWED_HOSTS=app.yourdomain.com
CSRF_TRUSTED_ORIGINS=https://app.yourdomain.com
CORS_ALLOWED_ORIGINS=https://app.yourdomain.com

DB_NAME=stockflow_db
DB_USER=<dedicated-application-user>
DB_PASSWORD=<strong-database-password>
MYSQL_ROOT_PASSWORD=<strong-mysql-root-password>
DB_HOST=mysql
DB_PORT=3306

APP_HTTP_PORT=8080
```

> [!IMPORTANT]
> When terminating HTTPS at an external reverse proxy, bind `APP_HTTP_PORT=127.0.0.1:8080` (or keep Nginx behind firewall) and configure the external proxy to pass `X-Forwarded-Proto https` and `Host $host` so Django's `SECURE_PROXY_SSL_HEADER = ("HTTP_X_FORWARDED_PROTO", "https")` works without redirect loops.

---

## 3. HTTPS / TLS Configuration Example (Host Nginx + Certbot)

```nginx
server {
    listen 443 ssl http2;
    server_name app.yourdomain.com;

    ssl_certificate /etc/letsencrypt/live/app.yourdomain.com/fullchain.pem;
    ssl_certificate_key /etc/letsencrypt/live/app.yourdomain.com/privkey.pem;

    client_max_body_size 10M;

    location / {
        proxy_pass http://127.0.0.1:8080;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto https;
    }
}
```

### Django Production Security Settings (`backend/config/settings/production.py`)

Verified flags active when `DJANGO_SETTINGS_MODULE=config.settings.production`:
- `DEBUG = False`
- `SESSION_COOKIE_SECURE = True` & `SESSION_COOKIE_HTTPONLY = True`
- `CSRF_COOKIE_SECURE = True`
- `SECURE_SSL_REDIRECT = True` (overridable via `DJANGO_SECURE_SSL_REDIRECT=False` only for isolated local staging)
- `SECURE_HSTS_SECONDS = 31536000` (`includeSubDomains=True`, `preload=True`)
- `SECURE_PROXY_SSL_HEADER = ("HTTP_X_FORWARDED_PROTO", "https")`
- `X_FRAME_OPTIONS = "DENY"`
- `SECURE_CONTENT_TYPE_NOSNIFF = True`
- `SECURE_REFERRER_POLICY = "strict-origin-when-cross-origin"`

---

## 4. Build, Migrate, and Start

```bash
# Build production images and start all services
docker compose -f docker-compose.prod.yml up -d --build

# Check container health
docker compose -f docker-compose.prod.yml ps

# Verify Django production deploy checks inside the backend container
docker compose -f docker-compose.prod.yml exec backend python manage.py check --deploy

# Create an initial Platform Super Admin (interactive)
docker compose -f docker-compose.prod.yml exec backend python manage.py createsuperuser
```

Health endpoints:
- Application health check: `GET /api/v1/health/` (returns `200 OK` with database connectivity verification).

---

## 5. Persistent Storage, Backup, and Restore

### Named Docker Volumes
- `stockflow_mysql_prod_data`: MySQL 8.0 database data directory (`/var/lib/mysql`).
- `stockflow_media_prod_data`: Uploaded product images, company logos, and expense receipts (`/app/media`).

### Automated MySQL Backup (`mysqldump`)

```bash
mkdir -p backups
docker compose -f docker-compose.prod.yml exec -T mysql \
  mysqldump -u"$DB_USER" -p"$DB_PASSWORD" --single-transaction --routines --triggers "$DB_NAME" \
  | gzip > "backups/stockflow_$(date +%Y%m%d_%H%M%S).sql.gz"
```

### Media Volume Backup

```bash
docker run --rm \
  -v stockflow_media_prod_data:/source:ro \
  -v "$(pwd)/backups:/backup" \
  alpine tar czf "/backup/media_$(date +%Y%m%d_%H%M%S).tar.gz" -C /source .
```

### Restore Procedure

```bash
# 1. Stop application writes before restore
docker compose -f docker-compose.prod.yml stop backend frontend

# 2. Restore MySQL dump
gunzip -c backups/stockflow_YYYYMMDD_HHMMSS.sql.gz \
  | docker compose -f docker-compose.prod.yml exec -T mysql \
    mysql -u"$DB_USER" -p"$DB_PASSWORD" "$DB_NAME"

# 3. Restore media files (if needed)
docker run --rm \
  -v stockflow_media_prod_data:/target \
  -v "$(pwd)/backups:/backup" \
  alpine sh -c "rm -rf /target/* && tar xzf /backup/media_YYYYMMDD_HHMMSS.tar.gz -C /target"

# 4. Restart services and verify migrations
docker compose -f docker-compose.prod.yml start backend frontend
docker compose -f docker-compose.prod.yml exec backend python manage.py check --deploy
```
