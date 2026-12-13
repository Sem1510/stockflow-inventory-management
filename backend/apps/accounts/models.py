"""Custom User and BusinessMembership models."""

from django.conf import settings
from django.contrib.auth.models import AbstractBaseUser, PermissionsMixin
from django.db import models
from django.utils import timezone

from apps.accounts.managers import UserManager
from apps.common.models import TimeStampedModel


class User(AbstractBaseUser, PermissionsMixin, TimeStampedModel):
    """Email-authenticated StockFlow user with platform permission flags."""

    name = models.CharField(max_length=150)
    email = models.EmailField(unique=True, max_length=254)
    phone = models.CharField(max_length=20, blank=True)
    is_active = models.BooleanField(default=True, db_index=True)
    is_platform_admin = models.BooleanField(default=False, db_index=True)
    is_staff = models.BooleanField(default=False)

    objects = UserManager()

    USERNAME_FIELD = "email"
    REQUIRED_FIELDS = ["name"]

    class Meta:
        db_table = "users"
        ordering = ["name"]

    def __str__(self) -> str:
        return f"{self.name} ({self.email})"


class BusinessMembership(TimeStampedModel):
    """Associates a User with a Business and assigns their RBAC role."""

    class Role(models.TextChoices):
        OWNER = "OWNER", "Business Owner"
        MANAGER = "MANAGER", "Manager"
        CASHIER = "CASHIER", "Cashier"

    class Status(models.TextChoices):
        INVITED = "INVITED", "Invited"
        ACTIVE = "ACTIVE", "Active"
        SUSPENDED = "SUSPENDED", "Suspended"
        REVOKED = "REVOKED", "Revoked"

    business = models.ForeignKey(
        "tenancy.Business",
        on_delete=models.PROTECT,
        related_name="memberships",
        db_index=True,
    )
    user = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.PROTECT,
        related_name="memberships",
        db_index=True,
    )
    role = models.CharField(
        max_length=20,
        choices=Role.choices,
        default=Role.CASHIER,
        db_index=True,
    )
    status = models.CharField(
        max_length=20,
        choices=Status.choices,
        default=Status.ACTIVE,
        db_index=True,
    )
    joined_at = models.DateTimeField(default=timezone.now)

    class Meta:
        db_table = "business_memberships"
        constraints = [
            models.UniqueConstraint(
                fields=["business", "user"],
                name="uq_membership_business_user",
            ),
        ]
        indexes = [
            models.Index(
                fields=["business", "role", "status"],
                name="idx_membership_biz_role_status",
            ),
        ]

    def __str__(self) -> str:
        return f"{self.user.email} -> {self.business.name} ({self.role})"
