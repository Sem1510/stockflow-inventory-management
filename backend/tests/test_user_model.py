"""Unit and DB tests for custom User and BusinessMembership models."""

import pytest
from django.db import IntegrityError

from apps.accounts.models import BusinessMembership, User
from apps.tenancy.models import Business


def test_user_model_uses_email_as_username_field() -> None:
    assert User.USERNAME_FIELD == "email"
    assert User.REQUIRED_FIELDS == ["name"]


@pytest.mark.django_db
def test_unique_membership_per_business_and_user() -> None:
    biz = Business.objects.create(name="Metro Store", slug="metro-store")
    user = User.objects.create_user(
        email="staff@metro.example",
        name="Staff One",
        password="Secret123!",
    )

    BusinessMembership.objects.create(
        business=biz,
        user=user,
        role=BusinessMembership.Role.MANAGER,
    )
    with pytest.raises(IntegrityError):
        BusinessMembership.objects.create(
            business=biz,
            user=user,
            role=BusinessMembership.Role.CASHIER,
        )
