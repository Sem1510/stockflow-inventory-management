"""RBAC permissions, active business resolution, and role capability matrix."""

from typing import Any

from rest_framework import permissions
from rest_framework.request import Request
from rest_framework.views import APIView

from apps.accounts.models import BusinessMembership

ROLE_PERMISSIONS: dict[str, dict[str, bool]] = {
    BusinessMembership.Role.OWNER: {
        "view_dashboard": True,
        "manage_products": True,
        "view_products": True,
        "view_cost_prices": True,
        "manage_inventory": True,
        "manage_suppliers": True,
        "manage_purchases": True,
        "manage_customers": True,
        "use_pos": True,
        "view_all_sales": True,
        "void_sales": True,
        "manage_payments": True,
        "manage_returns": True,
        "manage_expenses": True,
        "view_reports": True,
        "manage_employees": True,
        "manage_settings": True,
        "view_audit_logs": True,
        "manage_restocking": True,
        "view_notifications": True,
    },
    BusinessMembership.Role.MANAGER: {
        "view_dashboard": True,
        "manage_products": True,
        "view_products": True,
        "view_cost_prices": True,
        "manage_inventory": True,
        "manage_suppliers": True,
        "manage_purchases": True,
        "manage_customers": True,
        "use_pos": True,
        "view_all_sales": True,
        "void_sales": True,
        "manage_payments": True,
        "manage_returns": True,
        "manage_expenses": True,
        "view_reports": True,
        "manage_employees": False,
        "manage_settings": False,
        "view_audit_logs": False,
        "manage_restocking": True,
        "view_notifications": True,
    },
    BusinessMembership.Role.CASHIER: {
        "view_dashboard": True,
        "manage_products": False,
        "view_products": True,
        "view_cost_prices": False,
        "manage_inventory": False,
        "manage_suppliers": False,
        "manage_purchases": False,
        "manage_customers": True,
        "use_pos": True,
        "view_all_sales": False,
        "void_sales": False,
        "manage_payments": True,
        "manage_returns": False,
        "manage_expenses": False,
        "view_reports": False,
        "manage_employees": False,
        "manage_settings": False,
        "view_audit_logs": False,
        "manage_restocking": False,
        "view_notifications": True,
    },
}


def get_permissions_for_role(role: str | None) -> dict[str, bool]:
    """Return a copy of module capability flags for the given membership role."""
    if role and role in ROLE_PERMISSIONS:
        return dict(ROLE_PERMISSIONS[role])
    return {key: False for key in ROLE_PERMISSIONS[BusinessMembership.Role.OWNER]}


def resolve_active_membership(
    request: Request,
    user: Any | None = None,
) -> BusinessMembership | None:
    """Resolve and validate the authenticated user's active business membership.

    Never trusts a business_id supplied by client headers or payloads; reads only
    from the server-side Django session and verifies ACTIVE status on both
    membership and business on every request.
    """
    target_user = user if user is not None else getattr(request, "user", None)
    if not target_user or not target_user.is_authenticated or not target_user.is_active:
        return None

    cached = getattr(request, "_cached_active_membership", None)
    if cached is not None:
        return cached

    active_qs = (
        BusinessMembership.objects.select_related("business")
        .filter(
            user=target_user,
            status=BusinessMembership.Status.ACTIVE,
            business__is_active=True,
        )
        .order_by("joined_at", "id")
    )

    session_business_id = request.session.get("active_business_id")
    membership: BusinessMembership | None = None

    if session_business_id is not None:
        membership = active_qs.filter(business_id=session_business_id).first()
        if membership is None:
            # Previously selected business became inactive or membership was revoked.
            request.session.pop("active_business_id", None)

    if membership is None:
        membership = active_qs.first()
        if membership is not None:
            request.session["active_business_id"] = membership.business_id

    request._cached_active_membership = membership  # type: ignore[attr-defined]
    return membership


class IsAuthenticatedActiveUser(permissions.BasePermission):
    """Require an authenticated and active User."""

    message = "Authentication with an active account is required."

    def has_permission(self, request: Request, view: APIView) -> bool:
        user = request.user
        return bool(user and user.is_authenticated and user.is_active)


class IsPlatformAdmin(permissions.BasePermission):
    """Restrict endpoint exclusively to active Platform Administrators."""

    message = "Platform administrator privileges are required."

    def has_permission(self, request: Request, view: APIView) -> bool:
        user = request.user
        return bool(
            user
            and user.is_authenticated
            and user.is_active
            and getattr(user, "is_platform_admin", False)
        )


class HasActiveBusinessMembership(permissions.BasePermission):
    """Require an active BusinessMembership for an active Business."""

    message = "An active business membership is required for this operation."

    def has_permission(self, request: Request, view: APIView) -> bool:
        user = request.user
        if not user or not user.is_authenticated or not user.is_active:
            return False
        membership = resolve_active_membership(request)
        if membership is None:
            return False
        request.active_membership = membership  # type: ignore[attr-defined]
        request.active_business = membership.business  # type: ignore[attr-defined]
        return True


def require_business_roles(*allowed_roles: str) -> type[permissions.BasePermission]:
    """Factory creating a DRF permission class enforcing specific membership roles."""

    class RoleScopedPermission(HasActiveBusinessMembership):
        message = "Your role does not permit this operation."

        def has_permission(self, request: Request, view: APIView) -> bool:
            if not super().has_permission(request, view):
                return False
            membership: BusinessMembership = request.active_membership  # type: ignore[attr-defined]
            return membership.role in allowed_roles

    RoleScopedPermission.__name__ = f"RequireRoles_{'_'.join(allowed_roles)}"
    return RoleScopedPermission


def require_business_capability(capability: str) -> type[permissions.BasePermission]:
    """Factory creating a DRF permission class checking a named capability flag."""

    class CapabilityPermission(HasActiveBusinessMembership):
        message = f"Permission '{capability}' is required."

        def has_permission(self, request: Request, view: APIView) -> bool:
            if not super().has_permission(request, view):
                return False
            membership: BusinessMembership = request.active_membership  # type: ignore[attr-defined]
            perms: dict[str, Any] = get_permissions_for_role(membership.role)
            return bool(perms.get(capability, False))

    CapabilityPermission.__name__ = f"RequireCapability_{capability}"
    return CapabilityPermission
