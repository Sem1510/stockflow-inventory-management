"""DRF views for Categories and Products management."""

from typing import Any

from django.db.models import Count, F, Q
from django.http import HttpResponse
from drf_spectacular.utils import OpenApiTypes, extend_schema
from rest_framework import status, viewsets
from rest_framework.decorators import action
from rest_framework.parsers import FormParser, JSONParser, MultiPartParser
from rest_framework.request import Request
from rest_framework.response import Response

from apps.accounts.permissions import require_business_capability
from apps.audit.models import AuditLog
from apps.catalog import labels, services
from apps.catalog.models import Category, Product
from apps.catalog.serializers import (
    CategorySerializer,
    ProductImportCsvSerializer,
    ProductSerializer,
)
from apps.common.exceptions import ConflictException


class CategoryViewSet(viewsets.ModelViewSet):
    """Business-scoped CRUD for product categories."""

    serializer_class = CategorySerializer
    lookup_value_regex = r"\d+"

    def get_permissions(self) -> list[Any]:
        if self.action in {"list", "retrieve"}:
            return [require_business_capability("view_products")()]
        return [require_business_capability("manage_products")()]

    def get_serializer_context(self) -> dict[str, Any]:
        ctx = super().get_serializer_context()
        ctx["business"] = getattr(self.request, "active_business", None)
        return ctx

    def get_queryset(self) -> Any:
        if getattr(self, "swagger_fake_view", False):
            return Category.objects.none()
        business = self.request.active_business  # type: ignore[attr-defined]
        qs = (
            Category.objects.filter(business=business)
            .annotate(product_count=Count("products"))
            .order_by("name")
        )
        search = str(self.request.query_params.get("search", "")).strip()
        if search:
            qs = qs.filter(Q(name__icontains=search) | Q(description__icontains=search))
        is_active = self.request.query_params.get("is_active")
        if is_active in {"true", "false"}:
            qs = qs.filter(is_active=(is_active == "true"))
        return qs

    def perform_create(self, serializer: CategorySerializer) -> None:
        business = self.request.active_business  # type: ignore[attr-defined]
        category = serializer.save(business=business)
        AuditLog.objects.create(
            business=business,
            user=self.request.user,  # type: ignore[arg-type]
            action="CATEGORY_CREATED",
            entity_type="Category",
            entity_id=str(category.id),
            old_values=None,
            new_values={"name": category.name},
        )

    def perform_update(self, serializer: CategorySerializer) -> None:
        category = serializer.save()
        AuditLog.objects.create(
            business=category.business,
            user=self.request.user,  # type: ignore[arg-type]
            action="CATEGORY_UPDATED",
            entity_type="Category",
            entity_id=str(category.id),
            old_values=None,
            new_values={"name": category.name, "is_active": category.is_active},
        )

    def perform_destroy(self, instance: Category) -> None:
        if instance.products.exists():
            raise ConflictException(
                "Category has linked products and cannot be deleted. Deactivate it instead."
            )
        instance.delete()


class ProductViewSet(viewsets.ModelViewSet):
    """Business-scoped CRUD, image upload, CSV import/export, and deactivation for Products."""

    serializer_class = ProductSerializer
    parser_classes = [MultiPartParser, FormParser, JSONParser]
    lookup_value_regex = r"\d+"

    def get_permissions(self) -> list[Any]:
        if self.action in {
            "list",
            "retrieve",
            "export_csv",
            "barcode_lookup",
            "barcode_label",
            "barcode_labels",
        }:
            return [require_business_capability("view_products")()]
        return [require_business_capability("manage_products")()]

    def get_serializer_context(self) -> dict[str, Any]:
        ctx = super().get_serializer_context()
        ctx["business"] = getattr(self.request, "active_business", None)
        ctx["membership"] = getattr(self.request, "active_membership", None)
        return ctx

    def get_queryset(self) -> Any:
        if getattr(self, "swagger_fake_view", False):
            return Product.objects.none()
        business = self.request.active_business  # type: ignore[attr-defined]
        qs = (
            Product.objects.select_related("category", "inventory")
            .filter(business=business)
        )

        search = str(self.request.query_params.get("search", "")).strip()
        if search:
            qs = qs.filter(
                Q(name__icontains=search)
                | Q(sku__icontains=search)
                | Q(barcode__icontains=search)
            )

        category_id = self.request.query_params.get("category")
        if category_id and category_id.isdigit():
            qs = qs.filter(category_id=int(category_id))

        is_active = self.request.query_params.get("is_active")
        if is_active in {"true", "false"}:
            qs = qs.filter(is_active=(is_active == "true"))

        stock_status = str(self.request.query_params.get("stock_status", "")).strip().lower()
        if stock_status == "in_stock":
            qs = qs.filter(inventory__available_quantity__gt=F("minimum_stock"))
        elif stock_status == "low_stock":
            qs = qs.filter(
                inventory__available_quantity__gt=0,
                inventory__available_quantity__lte=F("minimum_stock"),
            )
        elif stock_status == "out_of_stock":
            qs = qs.filter(Q(inventory__available_quantity=0) | Q(inventory__isnull=True))

        ordering = str(self.request.query_params.get("ordering", "name")).strip()
        allowed_orderings = {
            "name": "name",
            "-name": "-name",
            "selling_price": "selling_price",
            "-selling_price": "-selling_price",
            "created_at": "created_at",
            "-created_at": "-created_at",
            "available_quantity": "inventory__available_quantity",
            "-available_quantity": "-inventory__available_quantity",
        }
        return qs.order_by(allowed_orderings.get(ordering, "name"), "id")

    def create(self, request: Request, *args: Any, **kwargs: Any) -> Response:
        serializer = self.get_serializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        product = services.create_product_with_opening_stock(
            business=request.active_business,  # type: ignore[attr-defined]
            employee=request.user,  # type: ignore[arg-type]
            validated_data=dict(serializer.validated_data),
        )
        out = self.get_serializer(product)
        return Response(out.data, status=status.HTTP_201_CREATED)

    def update(self, request: Request, *args: Any, **kwargs: Any) -> Response:
        partial = kwargs.pop("partial", False)
        instance = self.get_object()
        serializer = self.get_serializer(instance, data=request.data, partial=partial)
        serializer.is_valid(raise_exception=True)
        product = services.update_product_catalog(
            product=instance,
            employee=request.user,  # type: ignore[arg-type]
            validated_data=dict(serializer.validated_data),
        )
        out = self.get_serializer(product)
        return Response(out.data, status=status.HTTP_200_OK)

    def destroy(self, request: Request, *args: Any, **kwargs: Any) -> Response:
        product = self.get_object()
        if services.product_has_historical_transactions(product):
            raise ConflictException(
                "This product has historical stock or transaction records and cannot be deleted. "
                "Deactivate the product instead."
            )
        inv = getattr(product, "inventory", None)
        if inv is not None:
            inv.delete()
        product.delete()
        return Response(status=status.HTTP_204_NO_CONTENT)

    @extend_schema(
        summary="Activate or Deactivate Product",
        request=OpenApiTypes.OBJECT,
        responses={200: ProductSerializer},
        tags=["Products"],
    )
    @action(detail=True, methods=["post"], url_path="toggle-active")
    def toggle_active(self, request: Request, pk: str | None = None) -> Response:
        product = self.get_object()
        old_state = product.is_active
        desired = request.data.get("is_active")
        product.is_active = (not old_state) if desired is None else bool(desired)
        product.save(update_fields=["is_active", "updated_at"])
        AuditLog.objects.create(
            business=product.business,
            user=request.user,  # type: ignore[arg-type]
            action="PRODUCT_STATUS_CHANGED",
            entity_type="Product",
            entity_id=str(product.id),
            old_values={"is_active": old_state},
            new_values={"is_active": product.is_active},
        )
        return Response(self.get_serializer(product).data, status=status.HTTP_200_OK)

    @extend_schema(
        summary="Export Products CSV",
        responses={200: OpenApiTypes.BINARY},
        tags=["Products"],
    )
    @action(detail=False, methods=["get"], url_path="export-csv")
    def export_csv(self, request: Request) -> HttpResponse:
        products = list(self.get_queryset())
        serializer = self.get_serializer()
        include_cost = serializer._can_view_cost_prices()
        csv_text = services.export_products_csv(products=products, include_cost=include_cost)
        response = HttpResponse(csv_text, content_type="text/csv; charset=utf-8")
        response["Content-Disposition"] = 'attachment; filename="stockflow-products.csv"'
        return response

    @extend_schema(
        summary="Import Products CSV",
        request=ProductImportCsvSerializer,
        responses={201: OpenApiTypes.OBJECT},
        tags=["Products"],
    )
    @action(detail=False, methods=["post"], url_path="import-csv")
    def import_csv(self, request: Request) -> Response:
        serializer = ProductImportCsvSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        result = services.import_products_csv(
            business=request.active_business,  # type: ignore[attr-defined]
            employee=request.user,  # type: ignore[arg-type]
            uploaded_file=serializer.validated_data["file"],
        )
        return Response(result, status=status.HTTP_201_CREATED)

    @extend_schema(
        summary="Exact Barcode or SKU Lookup for POS Scanning",
        responses={200: ProductSerializer},
        tags=["Products"],
    )
    @action(detail=False, methods=["get"], url_path="barcode-lookup")
    def barcode_lookup(self, request: Request) -> Response:
        code = str(request.query_params.get("code", "")).strip()
        if not code:
            return Response(
                {"detail": "Query parameter 'code' is required."},
                status=status.HTTP_400_BAD_REQUEST,
            )
        business = request.active_business  # type: ignore[attr-defined]
        qs = Product.objects.select_related("category", "inventory").filter(
            business=business,
            is_active=True,
        )
        matched = qs.filter(barcode__iexact=code).first()
        if matched is None:
            matched = qs.filter(sku__iexact=code).first()
        if matched is None:
            return Response(
                {"detail": f"No active product matched barcode or SKU '{code}'."},
                status=status.HTTP_404_NOT_FOUND,
            )
        return Response(self.get_serializer(matched).data, status=status.HTTP_200_OK)

    @extend_schema(
        summary="Generate Printable Internal Barcode / SKU Label PDF",
        responses={200: OpenApiTypes.BINARY},
        tags=["Products"],
    )
    @action(detail=True, methods=["get"], url_path="barcode-label")
    def barcode_label(self, request: Request, pk: str | None = None) -> HttpResponse:
        product = self.get_object()
        try:
            copies = max(1, min(48, int(request.query_params.get("copies", "1"))))
        except (TypeError, ValueError):
            copies = 1
        business = request.active_business  # type: ignore[attr-defined]
        pdf_bytes = labels.build_barcode_labels_pdf(
            business_name=business.name,
            currency=business.currency,
            entries=[(product, copies)],
        )
        download = str(request.query_params.get("download", "")).lower() == "true"
        disp = "attachment" if download else "inline"
        response = HttpResponse(pdf_bytes, content_type="application/pdf")
        response["Content-Disposition"] = f'{disp}; filename="label-{product.sku}.pdf"'
        return response

    @extend_schema(
        summary="Generate Batch Printable Barcode Labels PDF",
        request=OpenApiTypes.OBJECT,
        responses={200: OpenApiTypes.BINARY},
        tags=["Products"],
    )
    @action(detail=False, methods=["post"], url_path="barcode-labels")
    def barcode_labels(self, request: Request) -> Response | HttpResponse:
        raw_items = request.data.get("items")
        if not isinstance(raw_items, list) or not raw_items:
            return Response(
                {"items": "Provide a non-empty list of {product, copies} entries."},
                status=status.HTTP_400_BAD_REQUEST,
            )
        business = request.active_business  # type: ignore[attr-defined]
        product_ids = []
        copies_map: dict[int, int] = {}
        for row in raw_items:
            if not isinstance(row, dict) or not str(row.get("product", "")).isdigit():
                return Response(
                    {"items": "Each entry requires a numeric product id."},
                    status=status.HTTP_400_BAD_REQUEST,
                )
            pid = int(row["product"])
            copies = max(1, min(48, int(row.get("copies", 1) or 1)))
            product_ids.append(pid)
            copies_map[pid] = copies

        products_by_id = {
            p.id: p
            for p in Product.objects.filter(business=business, id__in=product_ids)
        }
        if len(products_by_id) != len(set(product_ids)):
            return Response(
                {"items": "One or more selected products do not belong to this business."},
                status=status.HTTP_400_BAD_REQUEST,
            )
        entries = [(products_by_id[pid], copies_map[pid]) for pid in product_ids]
        pdf_bytes = labels.build_barcode_labels_pdf(
            business_name=business.name,
            currency=business.currency,
            entries=entries,
        )
        response = HttpResponse(pdf_bytes, content_type="application/pdf")
        response["Content-Disposition"] = 'inline; filename="stockflow-barcode-labels.pdf"'
        return response
