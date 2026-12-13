"""Reusable security validators for file uploads and tenant inputs."""

from pathlib import Path
from typing import Any

from django.conf import settings
from rest_framework import serializers

ALLOWED_RASTER_IMAGE_EXTENSIONS = {".png", ".jpg", ".jpeg", ".webp"}
ALLOWED_RECEIPT_EXTENSIONS = {".pdf", ".png", ".jpg", ".jpeg", ".webp"}


def validate_uploaded_file(
    uploaded: Any,
    *,
    max_bytes: int,
    allowed_extensions: set[str],
    field_label: str = "File",
) -> Any:
    """Enforce maximum byte size and strict lowercase extension allowlist."""
    if uploaded is None:
        return uploaded

    if not getattr(settings, "MEDIA_UPLOADS_ENABLED", True):
        raise serializers.ValidationError(
            f"{field_label} storage is unavailable. Save without the attachment."
        )

    size = getattr(uploaded, "size", 0)
    if size and size > max_bytes:
        max_mb = max_bytes // (1024 * 1024)
        raise serializers.ValidationError(f"{field_label} size must not exceed {max_mb} MB.")

    filename = getattr(uploaded, "name", "") or ""
    ext = Path(filename).suffix.lower()
    if ext not in allowed_extensions:
        allowed_str = ", ".join(sorted(allowed_extensions))
        raise serializers.ValidationError(
            f"Unsupported file type '{ext or 'unknown'}'. Allowed: {allowed_str}."
        )
    return uploaded
