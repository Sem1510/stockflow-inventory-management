from django.contrib import admin

from .models import Expense, Payment


@admin.register(Payment)
class PaymentAdmin(admin.ModelAdmin):
    list_display = (
        "id",
        "business",
        "direction",
        "amount",
        "payment_method",
        "status",
        "payment_date",
        "employee",
    )
    list_filter = ("direction", "payment_method", "status", "business")
    search_fields = ("reference_number", "idempotency_key")


@admin.register(Expense)
class ExpenseAdmin(admin.ModelAdmin):
    list_display = (
        "id",
        "business",
        "category",
        "description",
        "amount",
        "payment_method",
        "expense_date",
    )
    list_filter = ("category", "payment_method", "business")
    search_fields = ("description", "business__name")
