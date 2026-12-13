from django.contrib import admin

from .models import AuditLog, Notification


@admin.register(Notification)
class NotificationAdmin(admin.ModelAdmin):
    list_display = (
        "id",
        "business",
        "notification_type",
        "product",
        "user",
        "is_read",
        "is_resolved",
        "created_at",
    )
    list_filter = ("notification_type", "is_read", "is_resolved", "business")
    search_fields = ("message", "product__sku")


@admin.register(AuditLog)
class AuditLogAdmin(admin.ModelAdmin):
    list_display = ("id", "business", "user", "action", "entity_type", "entity_id", "created_at")
    list_filter = ("action", "entity_type", "business")
    search_fields = ("action", "entity_type", "entity_id", "user__email")
    readonly_fields = (
        "business",
        "user",
        "action",
        "entity_type",
        "entity_id",
        "old_values",
        "new_values",
        "created_at",
        "updated_at",
    )
