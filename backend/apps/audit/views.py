"""DRF views for Audit Logs (Owner-scoped) and Notifications."""

from datetime import datetime, time
from typing import Any
from zoneinfo import ZoneInfo

from django.db.models import Q
from django.utils import timezone
from drf_spectacular.utils import OpenApiTypes, extend_schema
from rest_framework import status, viewsets
from rest_framework.decorators import action
from rest_framework.request import Request
from rest_framework.response import Response

from apps.accounts.models import BusinessMembership
from apps.accounts.permissions import require_business_capability
from apps.audit.models import AuditLog, Notification
from apps.audit.serializers import AuditLogSerializer, NotificationSerializer
from apps.audit.services import filter_notifications_for_settings, sync_business_alerts


class AuditLogViewSet(viewsets.ReadOnlyModelViewSet):
    """Owner-protected immutable AuditLog viewer with date, user, action, and search filters."""

    serializer_class = AuditLogSerializer
    lookup_value_regex = r"\d+"

    def get_permissions(self) -> list[Any]:
        return [require_business_capability("view_audit_logs")()]

    def get_queryset(self) -> Any:
        if getattr(self, "swagger_fake_view", False):
            return AuditLog.objects.none()
        business = self.request.active_business  # type: ignore[attr-defined]
        qs = (
            AuditLog.objects.select_related("user", "business")
            .filter(business=business)
            .order_by("-created_at", "-id")
        )

        action_param = str(self.request.query_params.get("action", "")).strip()
        if action_param:
            qs = qs.filter(action__iexact=action_param)

        entity_type = str(self.request.query_params.get("entity_type", "")).strip()
        if entity_type:
            qs = qs.filter(entity_type__iexact=entity_type)

        user_id = self.request.query_params.get("user")
        if user_id and user_id.isdigit():
            qs = qs.filter(user_id=int(user_id))

        search = str(self.request.query_params.get("search", "")).strip()
        if search:
            qs = qs.filter(
                Q(action__icontains=search)
                | Q(entity_type__icontains=search)
                | Q(entity_id__icontains=search)
                | Q(user__name__icontains=search)
                | Q(user__email__icontains=search)
            )

        settings_obj = getattr(business, "settings", None)
        tz_name = getattr(settings_obj, "timezone", "Asia/Kolkata") or "Asia/Kolkata"
        try:
            tz = ZoneInfo(tz_name)
        except Exception:
            tz = ZoneInfo("Asia/Kolkata")

        date_from = str(self.request.query_params.get("date_from", "")).strip()
        if date_from:
            try:
                parsed_from = datetime.strptime(date_from, "%Y-%m-%d").date()
                qs = qs.filter(
                    created_at__gte=timezone.make_aware(datetime.combine(parsed_from, time.min), tz)
                )
            except ValueError:
                pass

        date_to = str(self.request.query_params.get("date_to", "")).strip()
        if date_to:
            try:
                parsed_to = datetime.strptime(date_to, "%Y-%m-%d").date()
                qs = qs.filter(
                    created_at__lte=timezone.make_aware(datetime.combine(parsed_to, time.max), tz)
                )
            except ValueError:
                pass

        return qs

    @extend_schema(
        summary="Audit Log Filter Metadata (Actions & Users)",
        responses={200: OpenApiTypes.OBJECT},
        tags=["Audit Logs"],
    )
    @action(detail=False, methods=["get"], url_path="filters")
    def filters(self, request: Request) -> Response:
        business = request.active_business  # type: ignore[attr-defined]
        actions = list(
            AuditLog.objects.filter(business=business)
            .values_list("action", flat=True)
            .distinct()
            .order_by("action")
        )
        members = (
            BusinessMembership.objects.select_related("user")
            .filter(business=business)
            .order_by("user__name")
        )
        users = [{"id": m.user_id, "name": m.user.name, "email": m.user.email} for m in members]
        return Response({"actions": actions, "users": users}, status=status.HTTP_200_OK)


class NotificationViewSet(viewsets.ReadOnlyModelViewSet):
    """Tenant-scoped business notifications with read-acknowledgement endpoints."""

    serializer_class = NotificationSerializer
    lookup_value_regex = r"\d+"

    def get_permissions(self) -> list[Any]:
        return [require_business_capability("view_notifications")()]

    def get_queryset(self) -> Any:
        if getattr(self, "swagger_fake_view", False):
            return Notification.objects.none()
        business = self.request.active_business  # type: ignore[attr-defined]
        membership = self.request.active_membership  # type: ignore[attr-defined]
        qs = (
            Notification.objects.select_related("product", "user")
            .filter(business=business)
            .order_by("-created_at", "-id")
        )
        if membership.role != BusinessMembership.Role.OWNER:
            qs = qs.filter(Q(user__isnull=True) | Q(user=self.request.user))

        return filter_notifications_for_settings(qs, business, role=membership.role)

    def list(self, request: Request, *args: Any, **kwargs: Any) -> Response:
        business = request.active_business  # type: ignore[attr-defined]
        sync_business_alerts(business)
        queryset = self.filter_queryset(self.get_queryset())
        unread_count = queryset.filter(is_read=False).count()

        page = self.paginate_queryset(queryset)
        if page is not None:
            serializer = self.get_serializer(page, many=True)
            response = self.get_paginated_response(serializer.data)
            response.data["unread_count"] = unread_count
            return response

        serializer = self.get_serializer(queryset, many=True)
        return Response({"unread_count": unread_count, "results": serializer.data})

    @extend_schema(
        summary="Synchronize Business Alerts Now",
        request=OpenApiTypes.OBJECT,
        responses={200: OpenApiTypes.OBJECT},
        tags=["Notifications"],
    )
    @action(detail=False, methods=["post"], url_path="sync")
    def sync(self, request: Request) -> Response:
        business = request.active_business  # type: ignore[attr-defined]
        raw_days = request.data.get("overdue_payment_days", 7)
        try:
            overdue_days = max(0, int(raw_days))
        except (TypeError, ValueError):
            overdue_days = 7
        summary = sync_business_alerts(business, overdue_payment_days=overdue_days)
        return Response(summary, status=status.HTTP_200_OK)

    @extend_schema(
        summary="Mark Single Notification Read",
        request=OpenApiTypes.OBJECT,
        responses={200: NotificationSerializer},
        tags=["Notifications"],
    )
    @action(detail=True, methods=["post"], url_path="read")
    def mark_read(self, request: Request, pk: str | None = None) -> Response:
        notif = self.get_object()
        notif.is_read = True
        notif.save(update_fields=["is_read", "updated_at"])
        return Response(NotificationSerializer(notif).data, status=status.HTTP_200_OK)

    @extend_schema(
        summary="Mark All Notifications Read",
        request=OpenApiTypes.OBJECT,
        responses={200: OpenApiTypes.OBJECT},
        tags=["Notifications"],
    )
    @action(detail=False, methods=["post"], url_path="read-all")
    def mark_all_read(self, request: Request) -> Response:
        updated = self.get_queryset().filter(is_read=False).update(is_read=True)
        return Response({"marked_read": updated}, status=status.HTTP_200_OK)
