"""Shared abstract base models and cross-tenant validation helpers."""

from typing import Any

from django.core.exceptions import ValidationError
from django.db import models


class TimeStampedModel(models.Model):
    """Abstract base model adding created_at and updated_at timestamps."""

    created_at = models.DateTimeField(auto_now_add=True, db_index=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        abstract = True


class TenantModel(TimeStampedModel):
    """Abstract base model enforcing multi-tenant business ownership."""

    business = models.ForeignKey(
        "tenancy.Business",
        on_delete=models.PROTECT,
        related_name="%(app_label)s_%(class)s_set",
        db_index=True,
    )

    class Meta:
        abstract = True

    def assert_same_business(self, **related_objects: Any) -> None:
        """Verify all provided related objects belong to the same business."""
        errors: dict[str, str] = {}
        for field_name, obj in related_objects.items():
            if obj is None:
                continue
            obj_business_id = getattr(obj, "business_id", None)
            if obj_business_id != self.business_id:
                errors[field_name] = (
                    f"{field_name} must belong to the same business as this record."
                )
        if errors:
            raise ValidationError(errors)

    def assert_member_of_business(self, field_name: str, user: Any) -> None:
        """Verify a non-platform-admin user holds a membership in this business."""
        if user is None or getattr(user, "is_platform_admin", False):
            return
        from apps.accounts.models import BusinessMembership

        exists = BusinessMembership.objects.filter(
            business_id=self.business_id,
            user_id=user.pk,
        ).exists()
        if not exists:
            raise ValidationError(
                {field_name: "User must belong to this business via BusinessMembership."}
            )
