from django.urls import path

from apps.accounts.views import (
    AcceptInvitationView,
    ChangePasswordView,
    CsrfTokenView,
    CurrentUserView,
    DemoWorkspaceLoginView,
    ForgotPasswordView,
    LoginView,
    LogoutView,
    RegisterBusinessView,
    ResetPasswordView,
    SessionManagementView,
    UserProfileView,
)

urlpatterns = [
    path("csrf/", CsrfTokenView.as_view(), name="auth-csrf"),
    path("register/", RegisterBusinessView.as_view(), name="auth-register"),
    path("login/", LoginView.as_view(), name="auth-login"),
    path("demo/", DemoWorkspaceLoginView.as_view(), name="auth-demo"),
    path("logout/", LogoutView.as_view(), name="auth-logout"),
    path("me/", CurrentUserView.as_view(), name="auth-me"),
    path("profile/", UserProfileView.as_view(), name="auth-profile"),
    path("change-password/", ChangePasswordView.as_view(), name="auth-change-password"),
    path("sessions/", SessionManagementView.as_view(), name="auth-sessions"),
    path("forgot-password/", ForgotPasswordView.as_view(), name="auth-forgot-password"),
    path("reset-password/", ResetPasswordView.as_view(), name="auth-reset-password"),
    path("accept-invitation/", AcceptInvitationView.as_view(), name="auth-accept-invitation"),
]
