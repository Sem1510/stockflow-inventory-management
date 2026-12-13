"""Permission-aware cross-module global search endpoint for top navigation."""

from typing import Any

from django.db.models import Q
from drf_spectacular.utils import OpenApiTypes, extend_schema
from rest_framework import status
from rest_framework.request import Request
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.accounts.permissions import (
    HasActiveBusinessMembership,
    get_permissions_for_role,
)
from apps.catalog.models import Product
from apps.procurement.models import Purchase, Supplier
from apps.sales.models import Customer, Sale


class GlobalSearchView(APIView):
    """Search across products, customers, suppliers, invoices, and POs respecting RBAC."""

    permission_classes = [HasActiveBusinessMembership]

    @extend_schema(
        summary="Permission-Aware Global Search",
        responses={200: OpenApiTypes.OBJECT},
        tags=["Search"],
    )
    def get(self, request: Request) -> Response:
        query = str(request.query_params.get("q", "")).strip()
        if len(query) < 2:
            return Response({"query": query, "results": []}, status=status.HTTP_200_OK)

        business = request.active_business  # type: ignore[attr-defined]
        membership = request.active_membership  # type: ignore[attr-defined]
        perms = get_permissions_for_role(membership.role)

        results: list[dict[str, Any]] = []

        if perms.get("view_products"):
            products = (
                Product.objects.select_related("inventory")
                .filter(business=business)
                .filter(
                    Q(name__icontains=query)
                    | Q(sku__icontains=query)
                    | Q(barcode__icontains=query)
                )
                .order_by("name")[:5]
            )
            for prod in products:
                inv = getattr(prod, "inventory", None)
                qty = inv.available_quantity if inv is not None else 0
                results.append(
                    {
                        "type": "product",
                        "id": prod.id,
                        "title": prod.name,
                        "subtitle": f"SKU {prod.sku} · {qty} in stock · INR {prod.selling_price}",
                        "url": f"/products?search={prod.sku}",
                    }
                )

        if perms.get("manage_customers"):
            customers = (
                Customer.objects.filter(business=business)
                .filter(
                    Q(name__icontains=query)
                    | Q(phone__icontains=query)
                    | Q(email__icontains=query)
                )
                .order_by("name")[:5]
            )
            for cust in customers:
                results.append(
                    {
                        "type": "customer",
                        "id": cust.id,
                        "title": cust.name,
                        "subtitle": cust.phone or cust.email or "Registered Customer",
                        "url": f"/customers/{cust.id}",
                    }
                )

        if perms.get("manage_suppliers"):
            suppliers = (
                Supplier.objects.filter(business=business)
                .filter(
                    Q(name__icontains=query)
                    | Q(company_name__icontains=query)
                    | Q(phone__icontains=query)
                )
                .order_by("name")[:5]
            )
            for sup in suppliers:
                results.append(
                    {
                        "type": "supplier",
                        "id": sup.id,
                        "title": sup.name,
                        "subtitle": sup.company_name or sup.phone or "Supplier",
                        "url": f"/suppliers/{sup.id}",
                    }
                )

        if perms.get("use_pos"):
            sales_qs = Sale.objects.select_related("customer").filter(business=business)
            if not perms.get("view_all_sales"):
                sales_qs = sales_qs.filter(created_by=request.user)
            sales = (
                sales_qs.filter(
                    Q(invoice_number__icontains=query) | Q(customer__name__icontains=query)
                )
                .order_by("-created_at", "-id")[:5]
            )
            for sale in sales:
                cname = sale.customer.name if sale.customer else "Walk-in Customer"
                results.append(
                    {
                        "type": "invoice",
                        "id": sale.id,
                        "title": sale.invoice_number,
                        "subtitle": f"{cname} · INR {sale.total_amount} · {sale.status}",
                        "url": f"/sales/{sale.id}",
                    }
                )

        if perms.get("manage_purchases"):
            purchases = (
                Purchase.objects.select_related("supplier")
                .filter(business=business)
                .filter(
                    Q(purchase_number__icontains=query)
                    | Q(supplier__name__icontains=query)
                )
                .order_by("-order_date", "-id")[:5]
            )
            for po in purchases:
                results.append(
                    {
                        "type": "purchase",
                        "id": po.id,
                        "title": po.purchase_number,
                        "subtitle": f"{po.supplier.name} · INR {po.total_amount} · {po.status}",
                        "url": f"/purchases/{po.id}",
                    }
                )

        return Response({"query": query, "results": results}, status=status.HTTP_200_OK)
