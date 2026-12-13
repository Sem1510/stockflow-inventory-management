# StockFlow Production Deployment Guide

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
