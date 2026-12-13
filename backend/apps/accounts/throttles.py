"""Rate limiting throttles for authentication endpoints."""

from rest_framework.request import Request
from rest_framework.throttling import SimpleRateThrottle
from rest_framework.views import APIView


class LoginRateThrottle(SimpleRateThrottle):
    """Rate-limit login attempts per client IP + submitted email."""

    scope = "login_attempts"

    def get_cache_key(self, request: Request, view: APIView) -> str | None:
        ident = self.get_ident(request)
        email = ""
        if isinstance(request.data, dict):
            email = str(request.data.get("email", "")).strip().lower()
        return self.cache_format % {
            "scope": self.scope,
            "ident": f"{ident}:{email}" if email else ident,
        }


class PasswordResetRateThrottle(SimpleRateThrottle):
    """Rate-limit password reset email requests per client IP."""

    scope = "password_reset"

    def get_cache_key(self, request: Request, view: APIView) -> str | None:
        return self.cache_format % {
            "scope": self.scope,
            "ident": self.get_ident(request),
        }
