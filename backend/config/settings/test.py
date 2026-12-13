"""Test settings for StockFlow.

Strictly targets MySQL (`TEST_DB_*` credentials when configured, otherwise `DB_*`
credentials such as in CI) and refuses silent fallback to SQLite unless
ALLOW_SQLITE_TEST_FALLBACK=True is explicitly specified.
"""

import os

from django.core.exceptions import ImproperlyConfigured

from .base import parse_bool_env
from .development import *  # noqa: F403

MIDDLEWARE = [m for m in MIDDLEWARE if "whitenoise" not in m.lower()]  # noqa: F405

_test_user = os.environ.get("TEST_DB_USER") or os.environ.get("DB_USER")
_test_password = (
    os.environ.get("TEST_DB_PASSWORD")
    if os.environ.get("TEST_DB_USER")
    else os.environ.get("DB_PASSWORD")
)
_test_db_name = os.environ.get("TEST_DB_NAME") or (
    f"test_{os.environ.get('DB_NAME', 'stockflow_db')}"
)

if _test_user:
    DATABASES = {
        "default": {
            "ENGINE": "django.db.backends.mysql",
            "NAME": os.environ.get("TEST_DB_NAME") or os.environ.get("DB_NAME", "stockflow_db"),
            "USER": _test_user,
            "PASSWORD": _test_password or "",
            "HOST": os.environ.get("DB_HOST", "127.0.0.1"),
            "PORT": os.environ.get("DB_PORT", "3306"),
            "OPTIONS": {
                "charset": "utf8mb4",
                "init_command": (
                    "SET sql_mode='STRICT_TRANS_TABLES', "
                    "default_storage_engine=INNODB"
                ),
            },
            "TEST": {
                "NAME": _test_db_name,
                "CHARSET": "utf8mb4",
                "COLLATION": "utf8mb4_unicode_ci",
            },
        }
    }
elif parse_bool_env("ALLOW_SQLITE_TEST_FALLBACK", default=False):
    DATABASES = {
        "default": {
            "ENGINE": "django.db.backends.sqlite3",
            "NAME": ":memory:",
        }
    }
else:
    raise ImproperlyConfigured(
        "MySQL test credentials (TEST_DB_USER/TEST_DB_PASSWORD or DB_USER/DB_PASSWORD) "
        "are required. Silent fallback to SQLite is disabled."
    )
