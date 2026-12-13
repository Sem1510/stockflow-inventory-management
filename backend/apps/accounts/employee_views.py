"""Owner-only Employee Management views (invite, role/status updates, activity history)."""

from typing import Any

from django.db.models import Q
from drf_spectacular.utils import OpenApiTypes, extend_schema
from rest_framework import mixins, status, viewsets
from rest_framework.decorators import action
from rest_framework.request import Request
from rest_framework.response import Response

from apps.accounts import employee_services
from apps.accounts.models import BusinessMembership
from apps.accounts.permissions import require_business_capability
from apps.accounts.serializers import (
    EmployeeInviteSerializer,
    EmployeeMembershipSerializer,
    EmployeeUpdateSerializer,
)
from apps.audit.models import AuditLog


class EmployeeViewSet(
    mixins.ListModelMixin,
    mixins.RetrieveModelMixin,
    mixins.CreateModelMixin,
    mixins.UpdateModelMixin,
    viewsets.GenericViewSet,
):
    """Business-scoped employee invitation, role assignment, status toggle, and activity."""

    lookup_value_regex = r"\d+"

    def get_permissions(self) -> list[Any]:
        return [require_business_capability("manage_employees")()]

    def get_serializer_class(self) -> type[Any]:
        if self.action == "create":
            return EmployeeInviteSerializer
        if self.action in {"update", "partial_update"}:
            return EmployeeUpdateSerializer
        return EmployeeMembershipSerializer

    def get_queryset(self) -> Any:
        if getattr(self, "swagger_fake_view", False):
            return BusinessMembership.objects.none()
        business = self.request.active_business  # type: ignore[attr-defined]
        qs = (
            BusinessMembership.objects.select_related("user", "business")
            .filter(business=business)
            .order_by("joined_at", "id")
        )

        search = str(self.request.query_params.get("search", "")).strip()
        if search:
            qs = qs.filter(
                Q(user__name__icontains=search)
                | Q(user__email__icontains=search)
                | Q(user__phone__icontains=search)
            )

        role = str(self.request.query_params.get("role", "")).strip().upper()
        if role in set(BusinessMembership.Role.values):
            qs = qs.filter(role=role)

        emp_status = str(self.request.query_params.get("status", "")).strip().upper()
        if emp_status in set(BusinessMembership.Status.values):
            qs = qs.filter(status=emp_status)

        return qs

    @extend_schema(
        summary="Invite Employee by Email",
        request=EmployeeInviteSerializer,
        responses={201: EmployeeMembershipSerializer},
        tags=["Employees"],
    )
    def create(self, request: Request, *args: Any, **kwargs: Any) -> Response:
        serializer = EmployeeInviteSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data
        membership = employee_services.invite_employee(
            business=request.active_business,  # type: ignore[attr-defined]
            inviter=request.user,  # type: ignore[arg-type]
            name=data["name"],
            email=data["email"],
            role=data["role"],
            phone=data.get("phone", ""),
        )
        return Response(
            EmployeeMembershipSerializer(membership).data,
            status=status.HTTP_201_CREATED,
        )

    @extend_schema(
        summary="Update Employee Role or Membership Status",
        request=EmployeeUpdateSerializer,
        responses={200: EmployeeMembershipSerializer},
        tags=["Employees"],
    )
    def partial_update(self, request: Request, *args: Any, **kwargs: Any) -> Response:
        membership = self.get_object()
        serializer = EmployeeUpdateSerializer(data=request.data, partial=True)
        serializer.is_valid(raise_exception=True)
        updated = employee_services.update_employee_membership(
            business=request.active_business,  # type: ignore[attr-defined]
            membership=membership,
            actor=request.user,  # type: ignore[arg-type]
            role=serializer.validated_data.get("role"),
            status_value=serializer.validated_data.get("status"),
        )
        return Response(EmployeeMembershipSerializer(updated).data, status=status.HTTP_200_OK)

    @extend_schema(
        summary="Resend Employee Invitation Email",
        request=OpenApiTypes.OBJECT,
        responses={200: EmployeeMembershipSerializer},
        tags=["Employees"],
    )
    @action(detail=True, methods=["post"], url_path="resend-invite")
    def resend_invite(self, request: Request, pk: str | None = None) -> Response:
        membership = self.get_object()
        updated = employee_services.resend_employee_invitation(
            business=request.active_business,  # type: ignore[attr-defined]
            membership=membership,
            actor=request.user,  # type: ignore[arg-type]
        )
        return Response(EmployeeMembershipSerializer(updated).data, status=status.HTTP_200_OK)

    @extend_schema(
        summary="Employee Activity History",
        responses={200: OpenApiTypes.OBJECT},
        tags=["Employees"],
    )
    @action(detail=True, methods=["get"], url_path="activity")
    def activity(self, request: Request, pk: str | None = None) -> Response:
        membership = self.get_object()
        logs = AuditLog.objects.filter(
            business=request.active_business,  # type: ignore[attr-defined]
            user=membership.user,
        ).order_by("-created_at", "-id")[:50]
        return Response(
            {
                "employee": EmployeeMembershipSerializer(membership).data,
                "results": [
                    {
                        "id": log.id,
                        "action": log.action,
                        "entity_type": log.entity_type,
                        "entity_id": log.entity_id,
                        "old_values": log.old_values,
                        "new_values": log.new_values,
                        "created_at": log.created_at.isoformat(),
                    }
                    for log in logs
                ],
            },
            status=status.HTTP_200_OK,
        )
