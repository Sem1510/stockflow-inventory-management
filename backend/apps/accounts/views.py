"""Authentication, registration, password reset, and invitation API views."""

from django.middleware.csrf import get_token
from django.utils.decorators import method_decorator
from django.views.decorators.csrf import csrf_protect
from drf_spectacular.utils import OpenApiTypes, extend_schema
from rest_framework import permissions, status
from rest_framework.request import Request
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.accounts import employee_services, services
from apps.accounts.permissions import IsAuthenticatedActiveUser
from apps.accounts.serializers import (
    AcceptInvitationSerializer,
    ChangePasswordSerializer,
    ForgotPasswordSerializer,
    LoginSerializer,
    ProfileUpdateSerializer,
    RegisterBusinessSerializer,
    ResetPasswordSerializer,
)
from apps.accounts.throttles import LoginRateThrottle, PasswordResetRateThrottle


class CsrfTokenView(APIView):
    """Issues a CSRF cookie for SPA clients prior to state-changing requests."""

    permission_classes = [permissions.AllowAny]
    authentication_classes = []

    @extend_schema(
        summary="Issue CSRF Token",
        description="Sets the csrftoken cookie and returns confirmation for SPA clients.",
        responses={200: OpenApiTypes.OBJECT},
        tags=["Auth"],
    )
    def get(self, request: Request) -> Response:
        csrf_token = get_token(request)
        return Response({"csrfToken": csrf_token}, status=status.HTTP_200_OK)


@method_decorator(csrf_protect, name="dispatch")
class RegisterBusinessView(APIView):
    """Atomically registers a new Business, Owner User, Membership, and BusinessSettings."""

    permission_classes = [permissions.AllowAny]

    @extend_schema(
        summary="Register Business & Owner",
        request=RegisterBusinessSerializer,
        responses={201: OpenApiTypes.OBJECT},
        tags=["Auth"],
    )
    def post(self, request: Request) -> Response:
        serializer = RegisterBusinessSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data

        auth_context = services.register_business_owner(
            request,
            owner_name=data["owner_name"],
            email=data["email"],
            phone=data["phone"],
            business_name=data["business_name"],
            business_address=data["business_address"],
            password=data["password"],
        )
        return Response(auth_context, status=status.HTTP_201_CREATED)


@method_decorator(csrf_protect, name="dispatch")
class LoginView(APIView):
    """Session-based login with Remember Me support and login rate limiting."""

    permission_classes = [permissions.AllowAny]
    throttle_classes = [LoginRateThrottle]

    @extend_schema(
        summary="Session Login",
        request=LoginSerializer,
        responses={200: OpenApiTypes.OBJECT},
        tags=["Auth"],
    )
    def post(self, request: Request) -> Response:
        serializer = LoginSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data

        auth_context = services.login_with_credentials(
            request,
            email=data["email"],
            password=data["password"],
            remember_me=data["remember_me"],
        )
        return Response(auth_context, status=status.HTTP_200_OK)


@method_decorator(csrf_protect, name="dispatch")
class DemoWorkspaceLoginView(APIView):
    """Signs the visitor into a strictly isolated fictional demonstration workspace."""

    permission_classes = [permissions.AllowAny]
    throttle_classes = [LoginRateThrottle]

    @extend_schema(
        summary="Enter Isolated Demo Workspace",
        request=OpenApiTypes.OBJECT,
        responses={200: OpenApiTypes.OBJECT},
        tags=["Auth"],
    )
    def post(self, request: Request) -> Response:
        auth_context = services.start_isolated_demo_session(request)
        return Response(auth_context, status=status.HTTP_200_OK)


@method_decorator(csrf_protect, name="dispatch")
class LogoutView(APIView):
    """Destroys the active Django session."""

    permission_classes = [permissions.IsAuthenticated]

    @extend_schema(
        summary="Session Logout",
        request=None,
        responses={200: OpenApiTypes.OBJECT},
        tags=["Auth"],
    )
    def post(self, request: Request) -> Response:
        services.logout_current_user(request)
        return Response({"detail": "Signed out successfully."}, status=status.HTTP_200_OK)


class CurrentUserView(APIView):
    """Returns authenticated user, active business, memberships, and role permissions."""

    permission_classes = [IsAuthenticatedActiveUser]

    @extend_schema(
        summary="Current Session Context",
        responses={200: OpenApiTypes.OBJECT},
        tags=["Auth"],
    )
    def get(self, request: Request) -> Response:
        context = services.build_auth_context(request, request.user)  # type: ignore[arg-type]
        return Response(context, status=status.HTTP_200_OK)


@method_decorator(csrf_protect, name="dispatch")
class ForgotPasswordView(APIView):
    """Triggers a password reset email without disclosing account existence."""

    permission_classes = [permissions.AllowAny]
    throttle_classes = [PasswordResetRateThrottle]

    @extend_schema(
        summary="Request Password Reset",
        request=ForgotPasswordSerializer,
        responses={200: OpenApiTypes.OBJECT},
        tags=["Auth"],
    )
    def post(self, request: Request) -> Response:
        serializer = ForgotPasswordSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        services.request_password_reset(email=serializer.validated_data["email"])
        return Response(
            {
                "detail": (
                    "If an active account matches that email, "
                    "password reset instructions have been sent."
                )
            },
            status=status.HTTP_200_OK,
        )


@method_decorator(csrf_protect, name="dispatch")
class ResetPasswordView(APIView):
    """Completes a password reset using a signed Django uid/token pair."""

    permission_classes = [permissions.AllowAny]

    @extend_schema(
        summary="Confirm Password Reset",
        request=ResetPasswordSerializer,
        responses={200: OpenApiTypes.OBJECT},
        tags=["Auth"],
    )
    def post(self, request: Request) -> Response:
        serializer = ResetPasswordSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data
        services.confirm_password_reset(
            uid=data["uid"],
            token=data["token"],
            new_password=data["new_password"],
        )
        return Response(
            {"detail": "Password has been reset successfully. You can now sign in."},
            status=status.HTTP_200_OK,
        )


@method_decorator(csrf_protect, name="dispatch")
class AcceptInvitationView(APIView):
    """Inspects or accepts an employee invitation token."""

    permission_classes = [permissions.AllowAny]

    @extend_schema(
        summary="Inspect Employee Invitation",
        responses={200: OpenApiTypes.OBJECT},
        tags=["Auth"],
    )
    def get(self, request: Request) -> Response:
        token = str(request.query_params.get("token", "")).strip()
        if not token:
            return Response(
                {"token": ["Invitation token is required."]},
                status=status.HTTP_400_BAD_REQUEST,
            )
        details = services.inspect_invitation(token=token)
        return Response(details, status=status.HTTP_200_OK)

    @extend_schema(
        summary="Accept Employee Invitation",
        request=AcceptInvitationSerializer,
        responses={200: OpenApiTypes.OBJECT},
        tags=["Auth"],
    )
    def post(self, request: Request) -> Response:
        serializer = AcceptInvitationSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data
        auth_context = services.accept_invitation(
            request,
            token=data["token"],
            name=data.get("name"),
            phone=data.get("phone"),
            password=data.get("password"),
        )
        return Response(auth_context, status=status.HTTP_200_OK)


@method_decorator(csrf_protect, name="dispatch")
class UserProfileView(APIView):
    """Updates personal profile fields for the authenticated user."""

    permission_classes = [IsAuthenticatedActiveUser]

    @extend_schema(
        summary="Update Personal Profile",
        request=ProfileUpdateSerializer,
        responses={200: OpenApiTypes.OBJECT},
        tags=["Auth"],
    )
    def patch(self, request: Request) -> Response:
        serializer = ProfileUpdateSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        context = employee_services.update_personal_profile(
            request,
            name=serializer.validated_data["name"],
            phone=serializer.validated_data.get("phone", ""),
        )
        return Response(context, status=status.HTTP_200_OK)


@method_decorator(csrf_protect, name="dispatch")
class ChangePasswordView(APIView):
    """Changes the authenticated user's password while keeping the current session valid."""

    permission_classes = [IsAuthenticatedActiveUser]

    @extend_schema(
        summary="Change Own Password",
        request=ChangePasswordSerializer,
        responses={200: OpenApiTypes.OBJECT},
        tags=["Auth"],
    )
    def post(self, request: Request) -> Response:
        serializer = ChangePasswordSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        employee_services.change_user_password(
            request,
            current_password=serializer.validated_data["current_password"],
            new_password=serializer.validated_data["new_password"],
        )
        return Response({"detail": "Password updated successfully."}, status=status.HTTP_200_OK)


@method_decorator(csrf_protect, name="dispatch")
class SessionManagementView(APIView):
    """Lists active sessions for the current user and revokes other sessions."""

    permission_classes = [IsAuthenticatedActiveUser]

    @extend_schema(
        summary="List Active User Sessions",
        responses={200: OpenApiTypes.OBJECT},
        tags=["Auth"],
    )
    def get(self, request: Request) -> Response:
        sessions = employee_services.list_user_sessions(request)
        return Response({"results": sessions}, status=status.HTTP_200_OK)

    @extend_schema(
        summary="Revoke Other Active Sessions",
        request=None,
        responses={200: OpenApiTypes.OBJECT},
        tags=["Auth"],
    )
    def post(self, request: Request) -> Response:
        revoked = employee_services.revoke_other_user_sessions(request)
        return Response(
            {
                "revoked_count": revoked,
                "results": employee_services.list_user_sessions(request),
            },
            status=status.HTTP_200_OK,
        )
