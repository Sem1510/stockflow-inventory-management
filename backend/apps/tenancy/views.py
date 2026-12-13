"""Business membership listing, business switching, and platform administration views."""

from django.utils.decorators import method_decorator
from django.views.decorators.csrf import csrf_protect
from drf_spectacular.utils import OpenApiTypes, extend_schema
from rest_framework import status
from rest_framework.parsers import FormParser, JSONParser, MultiPartParser
from rest_framework.request import Request
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.accounts import services
from apps.accounts.models import BusinessMembership
from apps.accounts.permissions import (
    IsAuthenticatedActiveUser,
    IsPlatformAdmin,
    require_business_capability,
    resolve_active_membership,
)
from apps.accounts.serializers import SwitchBusinessSerializer
from apps.audit.models import AuditLog
from apps.tenancy.models import Business, BusinessSettings
from apps.tenancy.serializers import (
    BusinessSettingsUpdateSerializer,
    apply_business_settings_update,
    build_settings_payload,
)


class MyBusinessesListView(APIView):
    """Lists active businesses the authenticated user belongs to."""

    permission_classes = [IsAuthenticatedActiveUser]

    @extend_schema(
        summary="List User's Active Businesses",
        responses={200: OpenApiTypes.OBJECT},
        tags=["Businesses"],
    )
    def get(self, request: Request) -> Response:
        active_membership = resolve_active_membership(request)
        memberships = (
            BusinessMembership.objects.select_related("business")
            .filter(
                user=request.user,
                status=BusinessMembership.Status.ACTIVE,
                business__is_active=True,
            )
            .order_by("joined_at", "id")
        )
        results = [
            {
                "id": m.business_id,
                "name": m.business.name,
                "slug": m.business.slug,
                "currency": m.business.currency,
                "role": m.role,
                "membership_status": m.status,
                "is_current": bool(
                    active_membership and active_membership.business_id == m.business_id
                ),
                "joined_at": m.joined_at.isoformat(),
            }
            for m in memberships
        ]
        return Response(
            {
                "active_business_id": active_membership.business_id if active_membership else None,
                "results": results,
            },
            status=status.HTTP_200_OK,
        )


@method_decorator(csrf_protect, name="dispatch")
class SwitchBusinessView(APIView):
    """Switches the active business in the server-side session after membership verification."""

    permission_classes = [IsAuthenticatedActiveUser]

    @extend_schema(
        summary="Switch Active Business",
        request=SwitchBusinessSerializer,
        responses={200: OpenApiTypes.OBJECT},
        tags=["Businesses"],
    )
    def post(self, request: Request) -> Response:
        serializer = SwitchBusinessSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        context = services.switch_active_business(
            request,
            business_id=serializer.validated_data["business_id"],
        )
        return Response(context, status=status.HTTP_200_OK)


class PlatformBusinessListView(APIView):
    """Platform-administrator-only overview of all registered businesses."""

    permission_classes = [IsPlatformAdmin]

    @extend_schema(
        summary="Platform: List All Businesses",
        responses={200: OpenApiTypes.OBJECT},
        tags=["Platform Admin"],
    )
    def get(self, request: Request) -> Response:
        businesses = Business.objects.all().order_by("-created_at")
        results = [
            {
                "id": b.id,
                "name": b.name,
                "slug": b.slug,
                "email": b.email,
                "phone": b.phone,
                "currency": b.currency,
                "is_active": b.is_active,
                "member_count": b.memberships.filter(
                    status=BusinessMembership.Status.ACTIVE
                ).count(),
                "created_at": b.created_at.isoformat(),
            }
            for b in businesses
        ]
        return Response({"results": results}, status=status.HTTP_200_OK)


@method_decorator(csrf_protect, name="dispatch")
class PlatformBusinessToggleStatusView(APIView):
    """Platform-administrator-only endpoint to activate or suspend a business."""

    permission_classes = [IsPlatformAdmin]

    @extend_schema(
        summary="Platform: Toggle Business Active Status",
        request=OpenApiTypes.OBJECT,
        responses={200: OpenApiTypes.OBJECT},
        tags=["Platform Admin"],
    )
    def post(self, request: Request, business_id: int) -> Response:
        business = Business.objects.filter(pk=business_id).first()
        if business is None:
            return Response(
                {"detail": "Business not found."},
                status=status.HTTP_404_NOT_FOUND,
            )

        old_state = business.is_active
        desired = request.data.get("is_active")
        business.is_active = (not old_state) if desired is None else bool(desired)
        business.save(update_fields=["is_active", "updated_at"])

        AuditLog.objects.create(
            business=business,
            user=request.user,  # type: ignore[arg-type]
            action="PLATFORM_BUSINESS_STATUS_CHANGED",
            entity_type="Business",
            entity_id=str(business.id),
            old_values={"is_active": old_state},
            new_values={"is_active": business.is_active},
        )
        return Response(
            {"id": business.id, "name": business.name, "is_active": business.is_active},
            status=status.HTTP_200_OK,
        )


@method_decorator(csrf_protect, name="dispatch")
class BusinessSettingsView(APIView):
    """Owner-only read/update endpoint for Business Profile, Invoice, Appearance, and Alerts."""

    permission_classes = [require_business_capability("manage_settings")]
    parser_classes = [MultiPartParser, FormParser, JSONParser]

    @extend_schema(
        summary="Get Business Profile & Settings",
        responses={200: OpenApiTypes.OBJECT},
        tags=["Settings"],
    )
    def get(self, request: Request) -> Response:
        business = request.active_business  # type: ignore[attr-defined]
        settings_obj, _ = BusinessSettings.objects.get_or_create(business=business)
        return Response(
            build_settings_payload(business, settings_obj),
            status=status.HTTP_200_OK,
        )

    @extend_schema(
        summary="Update Business Profile & Settings",
        request=BusinessSettingsUpdateSerializer,
        responses={200: OpenApiTypes.OBJECT},
        tags=["Settings"],
    )
    def patch(self, request: Request) -> Response:
        serializer = BusinessSettingsUpdateSerializer(data=request.data, partial=True)
        serializer.is_valid(raise_exception=True)
        payload = apply_business_settings_update(
            business=request.active_business,  # type: ignore[attr-defined]
            actor=request.user,  # type: ignore[arg-type]
            validated_data=dict(serializer.validated_data),
        )
        return Response(payload, status=status.HTTP_200_OK)
