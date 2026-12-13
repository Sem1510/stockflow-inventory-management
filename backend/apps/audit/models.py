"""Notification and immutable AuditLog models."""

from django.conf import settings
from django.db import models

from apps.common.models import TenantModel, TimeStampedModel


class Notification(TenantModel):
    """Actionable business alert for low stock, procurement, or billing events."""

    class NotificationType(models.TextChoices):
        LOW_STOCK = "LOW_STOCK", "Low Stock"
        OUT_OF_STOCK = "OUT_OF_STOCK", "Out of Stock"
        PO_OVERDUE = "PO_OVERDUE", "Overdue Purchase Order"
        PO_RECEIVED = "PO_RECEIVED", "Purchase Order Received"
        PAYMENT_OVERDUE = "PAYMENT_OVERDUE", "Outstanding Payment Reminder"
        RETURN_CREATED = "RETURN_CREATED", "Return Created"
        INVOICE_VOIDED = "INVOICE_VOIDED", "Invoice Voided"
        SYSTEM = "SYSTEM", "System Notice"

    user = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.PROTECT,
        related_name="notifications",
        null=True,
        blank=True,
    )
    product = models.ForeignKey(
        "catalog.Product",
        on_delete=models.PROTECT,
        related_name="notifications",
        null=True,
        blank=True,
    )
    notification_type = models.CharField(
        max_length=24,
        choices=NotificationType.choices,
        db_index=True,
    )
    reference_type = models.CharField(max_length=40, blank=True, default="")
    reference_id = models.PositiveBigIntegerField(null=True, blank=True)
    action_url = models.CharField(max_length=255, blank=True, default="")
    message = models.TextField()
    is_read = models.BooleanField(default=False, db_index=True)
    is_resolved = models.BooleanField(default=False, db_index=True)

    class Meta:
        db_table = "notifications"
        ordering = ["-created_at", "-id"]
        indexes = [
            models.Index(
                fields=["business", "is_read", "is_resolved", "created_at"],
                name="idx_notif_biz_state_dt",
            ),
            models.Index(
                fields=[
                    "business",
                    "notification_type",
                    "is_resolved",
                    "reference_type",
                    "reference_id",
                ],
                name="idx_notif_dedupe_ref",
            ),
        ]

    def clean(self) -> None:
        super().clean()
        if self.product is not None:
            self.assert_same_business(product=self.product)
        if self.user is not None:
            self.assert_member_of_business("user", self.user)

    def __str__(self) -> str:
        return f"[{self.notification_type}] {self.business.name}"


class AuditLog(TimeStampedModel):
    """Append-only audit trail for business and platform actions."""

    business = models.ForeignKey(
        "tenancy.Business",
        on_delete=models.PROTECT,
        related_name="audit_logs",
        null=True,
        blank=True,
        db_index=True,
    )
    user = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.PROTECT,
        related_name="audit_logs",
        null=True,
        blank=True,
    )
    action = models.CharField(max_length=64, db_index=True)
    entity_type = models.CharField(max_length=64, db_index=True)
    entity_id = models.CharField(max_length=64)
    old_values = models.JSONField(null=True, blank=True)
    new_values = models.JSONField(null=True, blank=True)

    class Meta:
        db_table = "audit_logs"
        ordering = ["-created_at", "-id"]
        indexes = [
            models.Index(fields=["business", "created_at"], name="idx_audit_biz_dt"),
            models.Index(fields=["business", "action"], name="idx_audit_biz_action"),
        ]

    def __str__(self) -> str:
        return f"{self.action} {self.entity_type}:{self.entity_id}"
