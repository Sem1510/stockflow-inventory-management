"""Domain services for authentication, registration, password reset, and invitations."""

import uuid
from typing import Any

from django.conf import settings
from django.contrib.auth import authenticate, login, logout
from django.contrib.auth.password_validation import validate_password
from django.contrib.auth.tokens import default_token_generator
from django.core import signing
from django.core.exceptions import ValidationError as DjangoValidationError
from django.core.mail import send_mail
from django.db import transaction
from django.middleware.csrf import rotate_token
from django.utils import timezone
from django.utils.encoding import force_bytes, force_str
from django.utils.http import urlsafe_base64_decode, urlsafe_base64_encode
from django.utils.text import slugify
from rest_framework.exceptions import AuthenticationFailed, PermissionDenied, ValidationError
from rest_framework.request import Request

from apps.accounts.models import BusinessMembership, User
from apps.accounts.permissions import get_permissions_for_role, resolve_active_membership
from apps.audit.models import AuditLog
from apps.tenancy.models import Business, BusinessSettings

INVITE_TOKEN_SALT = "stockflow.employee_invite"
INVITE_TOKEN_MAX_AGE_SECONDS = 60 * 60 * 24 * 7  # 7 days
REMEMBER_ME_SESSION_AGE_SECONDS = 60 * 60 * 24 * 14  # 14 days


def _generate_unique_business_slug(business_name: str) -> str:
    base = slugify(business_name)[:140] or "business"
    candidate = base
    while Business.objects.filter(slug=candidate).exists():
        candidate = f"{base}-{uuid.uuid4().hex[:6]}"
    return candidate


def _validate_password_or_raise(password: str, user: User | None = None) -> None:
    try:
        validate_password(password, user=user)
    except DjangoValidationError as exc:
        raise ValidationError({"password": list(exc.messages)}) from exc


def build_auth_context(request: Request, user: User) -> dict[str, Any]:
    """Build complete session context for /auth/me/, login, register, and switch."""
    active_membership = resolve_active_membership(request, user=user)
    memberships = list(
        BusinessMembership.objects.select_related("business")
        .filter(
            user=user,
            status=BusinessMembership.Status.ACTIVE,
            business__is_active=True,
        )
        .order_by("joined_at", "id")
    )

    businesses_payload = [
        {
            "id": m.business_id,
            "name": m.business.name,
            "slug": m.business.slug,
            "currency": m.business.currency,
            "is_demo": m.business.is_demo,
            "role": m.role,
            "membership_status": m.status,
            "joined_at": m.joined_at.isoformat(),
        }
        for m in memberships
    ]

    active_business_payload = None
    active_membership_payload = None
    if active_membership is not None:
        settings_obj = getattr(active_membership.business, "settings", None)
        active_business_payload = {
            "id": active_membership.business_id,
            "name": active_membership.business.name,
            "slug": active_membership.business.slug,
            "email": active_membership.business.email,
            "phone": active_membership.business.phone,
            "address": active_membership.business.address,
            "gst_number": active_membership.business.gst_number,
            "currency": active_membership.business.currency,
            "is_demo": active_membership.business.is_demo,
            "is_active": active_membership.business.is_active,
            "preferences": settings_obj.preferences if settings_obj else {},
        }
        active_membership_payload = {
            "id": active_membership.id,
            "role": active_membership.role,
            "status": active_membership.status,
            "joined_at": active_membership.joined_at.isoformat(),
        }

    return {
        "user": {
            "id": user.id,
            "name": user.name,
            "email": user.email,
            "phone": user.phone,
            "is_active": user.is_active,
            "is_platform_admin": user.is_platform_admin,
            "last_login": user.last_login.isoformat() if user.last_login else None,
        },
        "active_business": active_business_payload,
        "active_membership": active_membership_payload,
        "businesses": businesses_payload,
        "permissions": get_permissions_for_role(
            active_membership.role if active_membership else None
        ),
    }


@transaction.atomic
def register_business_owner(
    request: Request,
    *,
    owner_name: str,
    email: str,
    phone: str,
    business_name: str,
    business_address: str,
    password: str,
) -> dict[str, Any]:
    """Atomically register an Owner, Business, Membership, and BusinessSettings."""
    normalized_email = User.objects.normalize_email(email.strip())
    if User.objects.filter(email__iexact=normalized_email).exists():
        raise ValidationError({"email": ["An account with this email already exists."]})

    temp_user = User(name=owner_name.strip(), email=normalized_email, phone=phone.strip())
    _validate_password_or_raise(password, user=temp_user)

    user = User.objects.create_user(
        email=normalized_email,
        password=password,
        name=owner_name.strip(),
        phone=phone.strip(),
        is_active=True,
        is_platform_admin=False,
    )

    business = Business.objects.create(
        name=business_name.strip(),
        slug=_generate_unique_business_slug(business_name),
        email=normalized_email,
        phone=phone.strip(),
        address=business_address.strip(),
        currency="INR",
        is_active=True,
    )

    BusinessSettings.objects.create(
        business=business,
        timezone="Asia/Kolkata",
    )

    BusinessMembership.objects.create(
        business=business,
        user=user,
        role=BusinessMembership.Role.OWNER,
        status=BusinessMembership.Status.ACTIVE,
    )

    AuditLog.objects.create(
        business=business,
        user=user,
        action="BUSINESS_REGISTERED",
        entity_type="Business",
        entity_id=str(business.id),
        old_values=None,
        new_values={"business_name": business.name, "owner_email": user.email},
    )

    login(request._request, user)
    request.session["active_business_id"] = business.id
    rotate_token(request._request)

    return build_auth_context(request, user)


def login_with_credentials(
    request: Request,
    *,
    email: str,
    password: str,
    remember_me: bool = False,
) -> dict[str, Any]:
    """Authenticate credentials, validate active access, and establish session."""
    normalized_email = User.objects.normalize_email(email.strip())
    user = authenticate(request._request, username=normalized_email, password=password)

    if user is None:
        raise AuthenticationFailed("Invalid email address or password.")

    if not user.is_active:
        raise PermissionDenied("Your user account has been deactivated.")

    active_memberships = BusinessMembership.objects.select_related("business").filter(
        user=user,
        status=BusinessMembership.Status.ACTIVE,
        business__is_active=True,
    )
    if not user.is_platform_admin and not active_memberships.exists():
        invited_exists = BusinessMembership.objects.filter(
            user=user,
            status=BusinessMembership.Status.INVITED,
        ).exists()
        if invited_exists:
            raise PermissionDenied("Please accept your employee invitation link before signing in.")
        raise PermissionDenied("No active business membership found for your account.")

    login(request._request, user)
    request.session.set_expiry(REMEMBER_ME_SESSION_AGE_SECONDS if remember_me else 0)

    first_membership = active_memberships.order_by("joined_at", "id").first()
    if first_membership is not None:
        request.session["active_business_id"] = first_membership.business_id
    else:
        request.session.pop("active_business_id", None)

    rotate_token(request._request)

    AuditLog.objects.create(
        business=first_membership.business if first_membership else None,
        user=user,
        action="USER_LOGIN",
        entity_type="User",
        entity_id=str(user.id),
        old_values=None,
        new_values={"remember_me": remember_me},
    )

    return build_auth_context(request, user)


def logout_current_user(request: Request) -> None:
    """Terminate the active Django session."""
    user = getattr(request, "user", None)
    active_membership = resolve_active_membership(request)
    if user and user.is_authenticated:
        AuditLog.objects.create(
            business=active_membership.business if active_membership else None,
            user=user,
            action="USER_LOGOUT",
            entity_type="User",
            entity_id=str(user.id),
            old_values=None,
            new_values=None,
        )
    logout(request._request)


def request_password_reset(*, email: str) -> None:
    """Send password reset email if an active account matches without leaking existence."""
    normalized_email = User.objects.normalize_email(email.strip())
    user = User.objects.filter(email__iexact=normalized_email, is_active=True).first()
    if user is None or not user.has_usable_password():
        return

    uidb64 = urlsafe_base64_encode(force_bytes(user.pk))
    token = default_token_generator.make_token(user)
    base_url = settings.FRONTEND_BASE_URL.rstrip("/")
    reset_url = f"{base_url}/reset-password?uid={uidb64}&token={token}"

    send_mail(
        subject="Reset your StockFlow password",
        message=(
            f"Hello {user.name},\n\n"
            "We received a request to reset your StockFlow password.\n"
            f"Use the link below to set a new password:\n{reset_url}\n\n"
            "If you did not request this, you can safely ignore this email."
        ),
        from_email=settings.DEFAULT_FROM_EMAIL,
        recipient_list=[user.email],
        fail_silently=False,
    )

    AuditLog.objects.create(
        business=None,
        user=user,
        action="PASSWORD_RESET_REQUESTED",
        entity_type="User",
        entity_id=str(user.id),
        old_values=None,
        new_values=None,
    )


@transaction.atomic
def confirm_password_reset(*, uid: str, token: str, new_password: str) -> None:
    """Verify uid/token, validate password strength, and update user password."""
    try:
        user_id = force_str(urlsafe_base64_decode(uid))
        user = User.objects.get(pk=user_id, is_active=True)
    except (TypeError, ValueError, OverflowError, User.DoesNotExist) as exc:
        raise ValidationError({"token": ["Invalid or expired password reset link."]}) from exc

    if not default_token_generator.check_token(user, token):
        raise ValidationError({"token": ["Invalid or expired password reset link."]})

    _validate_password_or_raise(new_password, user=user)
    user.set_password(new_password)
    user.save(update_fields=["password", "updated_at"])

    AuditLog.objects.create(
        business=None,
        user=user,
        action="PASSWORD_RESET_COMPLETED",
        entity_type="User",
        entity_id=str(user.id),
        old_values=None,
        new_values=None,
    )


def create_invitation_token(membership: BusinessMembership) -> str:
    """Generate a signed time-limited invitation token for an INVITED membership."""
    return signing.dumps(
        {
            "membership_id": membership.id,
            "user_id": membership.user_id,
            "business_id": membership.business_id,
        },
        salt=INVITE_TOKEN_SALT,
    )


def _decode_invitation_membership(token: str) -> BusinessMembership:
    try:
        payload = signing.loads(
            token,
            salt=INVITE_TOKEN_SALT,
            max_age=INVITE_TOKEN_MAX_AGE_SECONDS,
        )
    except signing.BadSignature as exc:
        raise ValidationError({"token": ["Invalid or expired invitation link."]}) from exc

    membership = (
        BusinessMembership.objects.select_related("business", "user")
        .filter(
            id=payload.get("membership_id"),
            user_id=payload.get("user_id"),
            business_id=payload.get("business_id"),
            business__is_active=True,
            user__is_active=True,
        )
        .first()
    )
    if membership is None:
        raise ValidationError({"token": ["Invitation is no longer valid."]})
    if membership.status != BusinessMembership.Status.INVITED:
        raise ValidationError({"token": ["This invitation has already been used or revoked."]})
    return membership


def inspect_invitation(*, token: str) -> dict[str, Any]:
    """Return safe public metadata for an employee invitation token."""
    membership = _decode_invitation_membership(token)
    return {
        "business_name": membership.business.name,
        "role": membership.role,
        "email": membership.user.email,
        "name": membership.user.name,
        "requires_password_setup": not membership.user.has_usable_password(),
    }


@transaction.atomic
def accept_invitation(
    request: Request,
    *,
    token: str,
    name: str | None = None,
    phone: str | None = None,
    password: str | None = None,
) -> dict[str, Any]:
    """Accept a business invitation, set password if needed, and start a session."""
    decoded = _decode_invitation_membership(token)
    membership = (
        BusinessMembership.objects.select_for_update()
        .select_related("business", "user")
        .get(pk=decoded.pk)
    )
    if membership.status != BusinessMembership.Status.INVITED:
        raise ValidationError({"token": ["This invitation has already been used or revoked."]})

    user = membership.user
    if not user.has_usable_password():
        if not password:
            raise ValidationError({"password": ["Password is required to activate your account."]})
        _validate_password_or_raise(password, user=user)
        user.set_password(password)
    elif password:
        if not user.check_password(password):
            raise ValidationError(
                {"password": ["Incorrect password for your existing StockFlow account."]}
            )
    elif not (request.user.is_authenticated and request.user.pk == user.pk):
        raise ValidationError(
            {"password": ["Please enter your existing account password to accept this invitation."]}
        )

    if name and name.strip():
        user.name = name.strip()
    if phone is not None and phone.strip():
        user.phone = phone.strip()
    user.save()

    membership.status = BusinessMembership.Status.ACTIVE
    membership.joined_at = timezone.now()
    membership.save(update_fields=["status", "joined_at", "updated_at"])

    AuditLog.objects.create(
        business=membership.business,
        user=user,
        action="INVITATION_ACCEPTED",
        entity_type="BusinessMembership",
        entity_id=str(membership.id),
        old_values={"status": BusinessMembership.Status.INVITED},
        new_values={"status": BusinessMembership.Status.ACTIVE, "role": membership.role},
    )

    login(request._request, user)
    request.session["active_business_id"] = membership.business_id
    rotate_token(request._request)

    return build_auth_context(request, user)


def switch_active_business(request: Request, *, business_id: int) -> dict[str, Any]:
    """Switch the active business in session only if user holds ACTIVE membership."""
    user: User = request.user  # type: ignore[assignment]
    membership = (
        BusinessMembership.objects.select_related("business")
        .filter(
            user=user,
            business_id=business_id,
            status=BusinessMembership.Status.ACTIVE,
            business__is_active=True,
        )
        .first()
    )
    if membership is None:
        raise PermissionDenied("You do not have active access to the requested business.")

    request.session["active_business_id"] = membership.business_id
    if hasattr(request, "_cached_active_membership"):
        delattr(request, "_cached_active_membership")

    AuditLog.objects.create(
        business=membership.business,
        user=user,
        action="BUSINESS_SWITCHED",
        entity_type="Business",
        entity_id=str(membership.business_id),
        old_values=None,
        new_values={"business_id": membership.business_id},
    )

    return build_auth_context(request, user)


def start_isolated_demo_session(request: Request) -> dict[str, Any]:
    """Authenticate an isolated demo user into the dedicated demo business workspace."""
    from apps.tenancy.demo_service import ensure_isolated_demo_workspace

    demo_user, demo_business = ensure_isolated_demo_workspace()
    login(request._request, demo_user, backend="django.contrib.auth.backends.ModelBackend")
    request.session.set_expiry(0)
    request.session["active_business_id"] = demo_business.id
    rotate_token(request._request)

    AuditLog.objects.create(
        business=demo_business,
        user=demo_user,
        action="DEMO_SESSION_STARTED",
        entity_type="Business",
        entity_id=str(demo_business.id),
        old_values=None,
        new_values={"is_demo": True},
    )
    return build_auth_context(request, demo_user)
