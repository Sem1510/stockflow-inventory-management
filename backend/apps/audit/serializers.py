"""Serializers for Audit Logs and Business Notifications."""

from rest_framework import serializers

from apps.audit.models import AuditLog, Notification

FORBIDDEN_AUDIT_KEYS = ("password", "token", "cookie", "secret", "csrf")


def sanitize_audit_dict(data: dict | None) -> dict | None:
    if not isinstance(data, dict):
        return data
    return {
        k: ("[REDACTED]" if any(bad in k.lower() for bad in FORBIDDEN_AUDIT_KEYS) else v)
        for k, v in data.items()
    }


class AuditLogSerializer(serializers.ModelSerializer):
    """Read-only business audit log entry with sanitized old/new values."""

    user_name = serializers.SerializerMethodField()
    user_email = serializers.SerializerMethodField()
    old_values = serializers.SerializerMethodField()
    new_values = serializers.SerializerMethodField()

    class Meta:
        model = AuditLog
        fields = [
            "id",
            "user",
            "user_name",
            "user_email",
            "action",
            "entity_type",
            "entity_id",
            "old_values",
            "new_values",
            "created_at",
        ]

    def get_user_name(self, obj: AuditLog) -> str:
        return obj.user.name if obj.user else "System"

    def get_user_email(self, obj: AuditLog) -> str:
        return obj.user.email if obj.user else ""

    def get_old_values(self, obj: AuditLog) -> dict | None:
        return sanitize_audit_dict(obj.old_values)

    def get_new_values(self, obj: AuditLog) -> dict | None:
        return sanitize_audit_dict(obj.new_values)


class NotificationSerializer(serializers.ModelSerializer):
    product_name = serializers.CharField(source="product.name", read_only=True, default=None)
    product_sku = serializers.CharField(source="product.sku", read_only=True, default=None)

    class Meta:
        model = Notification
        fields = [
            "id",
            "notification_type",
            "product",
            "product_name",
            "product_sku",
            "reference_type",
            "reference_id",
            "action_url",
            "message",
            "is_read",
            "is_resolved",
            "created_at",
        ]
