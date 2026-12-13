"""DRF views for persistent POS Hold Cart and Resume Cart operations."""

from typing import Any

from drf_spectacular.utils import OpenApiTypes, extend_schema
from rest_framework import mixins, status, viewsets
from rest_framework.decorators import action
from rest_framework.request import Request
from rest_framework.response import Response

from apps.accounts.permissions import require_business_capability
from apps.sales import held_cart_services
from apps.sales.held_cart_serializers import (
    HeldCartCreateSerializer,
    HeldCartSerializer,
    serialize_resumed_cart,
)
from apps.sales.models import HeldCart


class HeldCartViewSet(
    mixins.ListModelMixin,
    mixins.CreateModelMixin,
    mixins.DestroyModelMixin,
    viewsets.GenericViewSet,
):
    """Hold active POS carts persistently and revalidate stock/prices on resume."""

    serializer_class = HeldCartSerializer
    lookup_value_regex = r"\d+"

    def get_permissions(self) -> list[Any]:
        return [require_business_capability("use_pos")()]

    def get_queryset(self) -> Any:
        if getattr(self, "swagger_fake_view", False):
            return HeldCart.objects.none()
        business = self.request.active_business  # type: ignore[attr-defined]
        return (
            HeldCart.objects.select_related("customer", "cashier")
            .filter(business=business)
            .order_by("-updated_at", "-id")
        )

    @extend_schema(
        summary="Hold Active POS Cart",
        request=HeldCartCreateSerializer,
        responses={201: HeldCartSerializer},
        tags=["POS Held Carts"],
    )
    def create(self, request: Request, *args: Any, **kwargs: Any) -> Response:
        business = request.active_business  # type: ignore[attr-defined]
        serializer = HeldCartCreateSerializer(
            data=request.data,
            context={"business": business},
        )
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data
        held = held_cart_services.hold_pos_cart(
            business=business,
            cashier=request.user,  # type: ignore[arg-type]
            items_input=data["items"],
            customer=data.get("customer"),
            hold_label=data.get("hold_label", ""),
            discount_amount=data.get("discount_amount"),
            notes=data.get("notes", ""),
        )
        return Response(HeldCartSerializer(held).data, status=status.HTTP_201_CREATED)

    @extend_schema(
        summary="Resume & Revalidate Held POS Cart",
        request=OpenApiTypes.OBJECT,
        responses={200: OpenApiTypes.OBJECT},
        tags=["POS Held Carts"],
    )
    @action(detail=True, methods=["post"], url_path="resume")
    def resume(self, request: Request, pk: str | None = None) -> Response:
        held_cart = self.get_object()
        resumed = held_cart_services.resume_held_cart(
            business=request.active_business,  # type: ignore[attr-defined]
            held_cart=held_cart,
            cashier=request.user,  # type: ignore[arg-type]
        )
        payload = serialize_resumed_cart(
            resumed,
            serializer_context={
                "request": request,
                "business": request.active_business,  # type: ignore[attr-defined]
                "membership": getattr(request, "active_membership", None),
            },
        )
        return Response(payload, status=status.HTTP_200_OK)
