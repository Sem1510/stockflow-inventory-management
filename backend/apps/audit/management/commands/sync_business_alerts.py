"""Management command to synchronize business alerts across active tenants.

Designed for cron / Docker scheduled execution (e.g. every 15 or 60 minutes):
  python manage.py sync_business_alerts --overdue-payment-days=7
"""

from typing import Any

from django.core.management.base import BaseCommand

from apps.audit.services import sync_business_alerts
from apps.tenancy.models import Business


class Command(BaseCommand):
    help = "Idempotently evaluate and sync low-stock, overdue PO, and overdue payment alerts."

    def add_arguments(self, parser: Any) -> None:
        parser.add_argument(
            "--overdue-payment-days",
            type=int,
            default=7,
            help="Minimum invoice age in days before raising PAYMENT_OVERDUE reminders.",
        )

    def handle(self, *args: Any, **options: Any) -> None:
        overdue_days = max(0, int(options["overdue_payment_days"]))
        businesses = Business.objects.filter(is_active=True).order_by("id")
        total_created = 0
        total_resolved = 0

        for business in businesses:
            result = sync_business_alerts(business, overdue_payment_days=overdue_days)
            total_created += result["created"]
            total_resolved += result["resolved"]
            self.stdout.write(
                f"{business.name}: created={result['created']} "
                f"resolved={result['resolved']} open={result['open_notifications']}"
            )

        self.stdout.write(
            self.style.SUCCESS(
                f"Alert sync complete across {businesses.count()} business(es): "
                f"created={total_created}, resolved={total_resolved}."
            )
        )
