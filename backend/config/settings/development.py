"""Development settings for StockFlow."""

import os
import secrets

from .base import *  # noqa: F403
from .base import parse_bool_env

DEBUG = parse_bool_env("DJANGO_DEBUG", default=True)

# Use DJANGO_SECRET_KEY from environment; generate ephemeral key only for local checks if unset.
SECRET_KEY = os.environ.get("DJANGO_SECRET_KEY") or secrets.token_urlsafe(50)

SESSION_COOKIE_SECURE = False
CSRF_COOKIE_SECURE = False
EMAIL_BACKEND = os.environ.get(
    "EMAIL_BACKEND",
    "django.core.mail.backends.console.EmailBackend",
)
