"""Domain services for Employee management, invitations, and account security."""

from typing import Any

from django.conf import settings
from django.contrib.auth import update_session_auth_hash
from django.contrib.sessions.models import Session
from django.core.mail import send_mail
from django.db import transaction
from django.utils import timezone
from rest_framework.exceptions import ValidationError
from rest_framework.request import Request

from apps.accounts.models import BusinessMembership, User
from apps.accounts.permissions import resolve_active_membership
from apps.accounts.services import (
    _validate_password_or_raise,
    build_auth_context,
    create_invitation_token,
)
from apps.audit.models import AuditLog
from apps.common.exceptions import ConflictException
from apps.tenancy.models import Business


def _send_invitation_email(*, membership: BusinessMembership, inviter: User) -> None:
    token = create_invitation_token(membership)
    base_url = getattr(settings, "FRONTEND_BASE_URL", "http://localhost:5173").rstrip("/")
    invite_link = f"{base_url}/accept-invitation?token={token}"
    subject = f"You're invited to join {membership.business.name} on StockFlow"
    message = (
        f"Hello {membership.user.name},\n\n"
        f"{inviter.name} has invited you to join {membership.business.name} as a "
        f"{membership.get_role_display()}.\n\n"
        f"Accept your invitation using this single-use link (expires in 7 days):\n"
        f"{invite_link}\n\n"
        "For your security, you will set or verify your password directly when accepting."
    )
    send_mail(
        subject=subject,
        message=message,
        from_email=getattr(settings, "DEFAULT_FROM_EMAIL", "no-reply@stockflow.local"),
        recipient_list=[membership.user.email],
        fail_silently=False,
    )


@transaction.atomic
def invite_employee(
    *,
    business: Business,
    inviter: User,
    name: str,
    email: str,
    role: str,
    phone: str = "",
) -> BusinessMembership:
    """Invite a new or existing user to the business using a single-use expiring token."""
    normalized_email = User.objects.normalize_email(email.strip().lower())
    cleaned_name = name.strip()
    if not cleaned_name:
        raise ValidationError({"name": "Employee full name is required."})
    if role not in set(BusinessMembership.Role.values):
        raise ValidationError({"role": "Invalid role selected."})

    user = User.objects.filter(email__iexact=normalized_email).first()
    if user is None:
        user = User(
            email=normalized_email,
            name=cleaned_name,
            phone=phone.strip(),
            is_active=True,
        )
        user.set_unusable_password()
        user.save()

    existing_membership = (
        BusinessMembership.objects.select_for_update()
        .filter(
            business=business,
            user=user,
        )
        .first()
    )

    if existing_membership is not None:
        if existing_membership.status == BusinessMembership.Status.ACTIVE:
            raise ConflictException("This user is already an active member of this business.")
        if existing_membership.status == BusinessMembership.Status.INVITED:
            raise ConflictException(
                "An active invitation is already pending for this email. Use Resend Invite instead."
            )
        old_status = existing_membership.status
        old_role = existing_membership.role
        existing_membership.role = role
        existing_membership.status = BusinessMembership.Status.INVITED
        existing_membership.save(update_fields=["role", "status", "updated_at"])
        membership = existing_membership
        audit_old: dict[str, Any] | None = {"role": old_role, "status": old_status}
    else:
        membership = BusinessMembership.objects.create(
            business=business,
            user=user,
            role=role,
            status=BusinessMembership.Status.INVITED,
        )
        audit_old = None

    _send_invitation_email(membership=membership, inviter=inviter)

    AuditLog.objects.create(
        business=business,
        user=inviter,
        action="EMPLOYEE_INVITED",
        entity_type="BusinessMembership",
        entity_id=str(membership.id),
        old_values=audit_old,
        new_values={
            "email": user.email,
            "name": user.name,
            "role": membership.role,
            "status": membership.status,
        },
    )
    return membership


def resend_employee_invitation(
    *,
    business: Business,
    membership: BusinessMembership,
    actor: User,
) -> BusinessMembership:
    """Re-send a signed single-use invitation link for a pending INVITED membership."""
    if membership.status != BusinessMembership.Status.INVITED:
        raise ConflictException("Only pending INVITED memberships can receive a resent invite.")
    _send_invitation_email(membership=membership, inviter=actor)
    AuditLog.objects.create(
        business=business,
        user=actor,
        action="EMPLOYEE_INVITATION_RESENT",
        entity_type="BusinessMembership",
        entity_id=str(membership.id),
        old_values=None,
        new_values={"email": membership.user.email, "role": membership.role},
    )
    return membership


@transaction.atomic
def update_employee_membership(
    *,
    business: Business,
    membership: BusinessMembership,
    actor: User,
    role: str | None = None,
    status_value: str | None = None,
) -> BusinessMembership:
    """Update an employee's role or membership status while protecting the final active owner."""
    # Lock all active owner memberships in this business to prevent concurrent final-owner loss
    active_owners = list(
        BusinessMembership.objects.select_for_update()
        .filter(
            business=business,
            role=BusinessMembership.Role.OWNER,
            status=BusinessMembership.Status.ACTIVE,
        )
        .order_by("id")
    )
    locked = (
        BusinessMembership.objects.select_for_update()
        .select_related("user")
        .get(pk=membership.pk, business=business)
    )

    old_role = locked.role
    old_status = locked.status
    target_role = role if role is not None else old_role
    target_status = status_value if status_value is not None else old_status

    if target_role not in set(BusinessMembership.Role.values):
        raise ValidationError({"role": "Invalid role."})
    if target_status not in set(BusinessMembership.Status.values):
        raise ValidationError({"status": "Invalid membership status."})

    if (
        old_status == BusinessMembership.Status.INVITED
        and target_status == BusinessMembership.Status.ACTIVE
    ):
        raise ConflictException(
            "Invited employees must accept their invitation link before becoming active."
        )

    was_active_owner = (
        old_role == BusinessMembership.Role.OWNER and old_status == BusinessMembership.Status.ACTIVE
    )
    remains_active_owner = (
        target_role == BusinessMembership.Role.OWNER
        and target_status == BusinessMembership.Status.ACTIVE
    )
    if was_active_owner and not remains_active_owner and len(active_owners) <= 1:
        raise ConflictException("Cannot demote or deactivate the final active business owner.")

    locked.role = target_role
    locked.status = target_status
    locked.save(update_fields=["role", "status", "updated_at"])

    if target_role != old_role and target_status == old_status:
        action = "EMPLOYEE_ROLE_CHANGED"
    elif target_status != old_status and target_role == old_role:
        action = "EMPLOYEE_STATUS_CHANGED"
    else:
        action = "EMPLOYEE_UPDATED"

    AuditLog.objects.create(
        business=business,
        user=actor,
        action=action,
        entity_type="BusinessMembership",
        entity_id=str(locked.id),
        old_values={"role": old_role, "status": old_status},
        new_values={
            "email": locked.user.email,
            "role": target_role,
            "status": target_status,
        },
    )
    return locked


def update_personal_profile(
    request: Request,
    *,
    name: str,
    phone: str,
) -> dict[str, Any]:
    """Update the authenticated user's own name and phone."""
    user: User = request.user  # type: ignore[assignment]
    cleaned_name = name.strip()
    if not cleaned_name:
        raise ValidationError({"name": "Full name is required."})
    old_values = {"name": user.name, "phone": user.phone}
    user.name = cleaned_name
    user.phone = phone.strip()
    user.save(update_fields=["name", "phone", "updated_at"])

    membership = resolve_active_membership(request)
    business = membership.business if membership else None
    AuditLog.objects.create(
        business=business,
        user=user,
        action="PROFILE_UPDATED",
        entity_type="User",
        entity_id=str(user.id),
        old_values=old_values,
        new_values={"name": user.name, "phone": user.phone},
    )
    return build_auth_context(request, user)


def change_user_password(
    request: Request,
    *,
    current_password: str,
    new_password: str,
) -> None:
    """Change the authenticated user's password safely without logging credentials."""
    user: User = request.user  # type: ignore[assignment]
    if not user.check_password(current_password):
        raise ValidationError({"current_password": ["Current password is incorrect."]})
    _validate_password_or_raise(new_password, user=user)
    user.set_password(new_password)
    user.save(update_fields=["password", "updated_at"])
    update_session_auth_hash(request._request, user)

    membership = resolve_active_membership(request)
    business = membership.business if membership else None
    AuditLog.objects.create(
        business=business,
        user=user,
        action="PASSWORD_CHANGED",
        entity_type="User",
        entity_id=str(user.id),
        old_values=None,
        new_values={"password_changed": True},
    )


def list_user_sessions(request: Request) -> list[dict[str, Any]]:
    """List active non-expired DB sessions belonging to the authenticated user."""
    user: User = request.user  # type: ignore[assignment]
    current_key = request.session.session_key
    now = timezone.now()
    active_sessions = Session.objects.filter(expire_date__gte=now).order_by("-expire_date")
    results: list[dict[str, Any]] = []
    for s in active_sessions:
        try:
            decoded = s.get_decoded()
        except Exception:
            continue
        if str(decoded.get("_auth_user_id", "")) == str(user.id):
            results.append(
                {
                    "session_hint": f"...{s.session_key[-6:]}"
                    if len(s.session_key) >= 6
                    else "current",
                    "is_current": s.session_key == current_key,
                    "active_business_id": decoded.get("active_business_id"),
                    "expire_date": s.expire_date.isoformat(),
                }
            )
    return results


def revoke_other_user_sessions(request: Request) -> int:
    """Delete all active sessions for the current user except the active request session."""
    user: User = request.user  # type: ignore[assignment]
    current_key = request.session.session_key
    now = timezone.now()
    revoked = 0
    for s in Session.objects.filter(expire_date__gte=now):
        if s.session_key == current_key:
            continue
        try:
            decoded = s.get_decoded()
        except Exception:
            continue
        if str(decoded.get("_auth_user_id", "")) == str(user.id):
            s.delete()
            revoked += 1

    membership = resolve_active_membership(request)
    AuditLog.objects.create(
        business=membership.business if membership else None,
        user=user,
        action="OTHER_SESSIONS_REVOKED",
        entity_type="User",
        entity_id=str(user.id),
        old_values=None,
        new_values={"revoked_count": revoked},
    )
    return revoked
