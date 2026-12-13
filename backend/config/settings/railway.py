"""Railway-only overrides. Keep the production session and proxy security settings."""

import os

from .production import *  # noqa: F403

ROOT_URLCONF = "config.railway_urls"
ALLOWED_HOSTS = [*ALLOWED_HOSTS, "healthcheck.railway.app"]  # noqa: F405
SECURE_SSL_REDIRECT = True
SECURE_REDIRECT_EXEMPT = [r"^api/v1/health/$"]

# Do not accept uploads on an ephemeral container filesystem.
MEDIA_UPLOADS_ENABLED = (
    os.environ.get("RAILWAY_VOLUME_MOUNT_PATH") == str(MEDIA_ROOT)  # noqa: F405
    and os.access(MEDIA_ROOT, os.W_OK)  # noqa: F405
)
