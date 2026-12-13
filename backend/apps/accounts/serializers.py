"""DRF serializers for authentication, registration, password reset, and switching."""

from typing import Any

from rest_framework import serializers

from apps.accounts.models import BusinessMembership


class RegisterBusinessSerializer(serializers.Serializer):
    owner_name = serializers.CharField(max_length=150)
    email = serializers.EmailField(max_length=254)
    phone = serializers.CharField(max_length=20)
    business_name = serializers.CharField(max_length=150)
    business_address = serializers.CharField()
    password = serializers.CharField(write_only=True, min_length=8)
    confirm_password = serializers.CharField(write_only=True, min_length=8)

    def validate(self, attrs: dict[str, Any]) -> dict[str, Any]:
        if attrs["password"] != attrs["confirm_password"]:
            raise serializers.ValidationError({"confirm_password": ["Passwords do not match."]})
        return attrs


class LoginSerializer(serializers.Serializer):
    email = serializers.EmailField(max_length=254)
    password = serializers.CharField(write_only=True)
    remember_me = serializers.BooleanField(required=False, default=False)


class ForgotPasswordSerializer(serializers.Serializer):
    email = serializers.EmailField(max_length=254)


class ResetPasswordSerializer(serializers.Serializer):
    uid = serializers.CharField()
    token = serializers.CharField()
    new_password = serializers.CharField(write_only=True, min_length=8)
    confirm_password = serializers.CharField(write_only=True, min_length=8)

    def validate(self, attrs: dict[str, Any]) -> dict[str, Any]:
        if attrs["new_password"] != attrs["confirm_password"]:
            raise serializers.ValidationError({"confirm_password": ["Passwords do not match."]})
        return attrs


class AcceptInvitationSerializer(serializers.Serializer):
    token = serializers.CharField()
    name = serializers.CharField(max_length=150, required=False, allow_blank=True)
    phone = serializers.CharField(max_length=20, required=False, allow_blank=True)
    password = serializers.CharField(write_only=True, required=False, allow_blank=True)
    confirm_password = serializers.CharField(write_only=True, required=False, allow_blank=True)

    def validate(self, attrs: dict[str, Any]) -> dict[str, Any]:
        pw = attrs.get("password", "")
        cpw = attrs.get("confirm_password", "")
        if pw and cpw and pw != cpw:
            raise serializers.ValidationError({"confirm_password": ["Passwords do not match."]})
        return attrs


class SwitchBusinessSerializer(serializers.Serializer):
    business_id = serializers.IntegerField(min_value=1)


class ProfileUpdateSerializer(serializers.Serializer):
    name = serializers.CharField(max_length=150)
    phone = serializers.CharField(max_length=20, required=False, allow_blank=True, default="")


class ChangePasswordSerializer(serializers.Serializer):
    current_password = serializers.CharField(write_only=True)
    new_password = serializers.CharField(write_only=True, min_length=8)
    confirm_password = serializers.CharField(write_only=True, min_length=8)

    def validate(self, attrs: dict[str, Any]) -> dict[str, Any]:
        if attrs["new_password"] != attrs["confirm_password"]:
            raise serializers.ValidationError({"confirm_password": ["New passwords do not match."]})
        return attrs


class EmployeeMembershipSerializer(serializers.ModelSerializer):
    user_id = serializers.IntegerField(source="user.id", read_only=True)
    name = serializers.CharField(source="user.name", read_only=True)
    email = serializers.EmailField(source="user.email", read_only=True)
    phone = serializers.CharField(source="user.phone", read_only=True)
    user_is_active = serializers.BooleanField(source="user.is_active", read_only=True)
    last_login = serializers.DateTimeField(source="user.last_login", read_only=True)
    role_label = serializers.CharField(source="get_role_display", read_only=True)
    status_label = serializers.CharField(source="get_status_display", read_only=True)

    class Meta:
        model = BusinessMembership
        fields = [
            "id",
            "user_id",
            "name",
            "email",
            "phone",
            "role",
            "role_label",
            "status",
            "status_label",
            "user_is_active",
            "last_login",
            "joined_at",
            "created_at",
            "updated_at",
        ]


class EmployeeInviteSerializer(serializers.Serializer):
    name = serializers.CharField(max_length=150)
    email = serializers.EmailField(max_length=254)
    phone = serializers.CharField(max_length=20, required=False, allow_blank=True, default="")
    role = serializers.ChoiceField(choices=BusinessMembership.Role.choices)


class EmployeeUpdateSerializer(serializers.Serializer):
    role = serializers.ChoiceField(choices=BusinessMembership.Role.choices, required=False)
    status = serializers.ChoiceField(
        choices=[
            (BusinessMembership.Status.ACTIVE, "Active"),
            (BusinessMembership.Status.SUSPENDED, "Suspended"),
            (BusinessMembership.Status.REVOKED, "Revoked"),
        ],
        required=False,
    )
