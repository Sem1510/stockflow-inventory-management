"""Serve Playwright through pytest-django's transactional MySQL live server."""

import os
import socket

import pytest


def main() -> int:
    os.environ.update(
        DJANGO_SETTINGS_MODULE="config.settings.test",
        ALLOW_SQLITE_TEST_FALLBACK="False",
        CSRF_TRUSTED_ORIGINS="http://127.0.0.1:5174",
        DJANGO_ALLOWED_HOSTS="127.0.0.1,localhost",
        DJANGO_DEBUG="False",
    )
    from config.settings import test

    db = test.DATABASES["default"]
    name = db["TEST"]["NAME"]
    application = os.environ.get("DB_NAME", "stockflow_db")
    if (
        db["ENGINE"] != "django.db.backends.mysql"
        or name.casefold() == application.casefold()
        or "test" not in name.lower().split("_")
    ):
        raise RuntimeError("A separate MySQL test schema is required")
    db["NAME"] = name
    return pytest.main([
        __file__, "--ds=config.settings.test", "--reuse-db",
        "--liveserver=127.0.0.1:8001", "-s", "-q", "--tb=short",
    ])


@pytest.mark.django_db(transaction=True)
def test_browser_session(live_server) -> None:
    from django.db import connection, transaction

    from apps.accounts.models import BusinessMembership, User
    from apps.tenancy.models import Business, BusinessSettings

    assert live_server.url == "http://127.0.0.1:8001"
    with connection.cursor() as cursor:
        cursor.execute("SELECT DATABASE()")
        assert cursor.fetchone() == (connection.settings_dict["TEST"]["NAME"],)
    run = os.environ["E2E_RUN"]
    with transaction.atomic():
        business = Business.objects.create(name="Fixture Stores", slug=f"fixture-{run}")
        BusinessSettings.objects.create(business=business)
        for role in BusinessMembership.Role.values:
            user = User.objects.create_user(
                email=f"{role.lower()}-{run}@example.com",
                password=os.environ["E2E_PASSWORD"],
                name=f"Fixture {role.title()}",
            )
            BusinessMembership.objects.create(business=business, user=user, role=role)
    # A control socket keeps the fixture alive until Playwright finishes.
    with socket.create_server(("127.0.0.1", 0)) as listener:
        listener.settimeout(30)
        print(f"STOCKFLOW_READY {listener.getsockname()[1]}", flush=True)
        client, _ = listener.accept()
        with client:
            client.recv(1)


if __name__ == "__main__":
    raise SystemExit(main())
