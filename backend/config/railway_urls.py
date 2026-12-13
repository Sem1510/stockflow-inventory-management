"""Expose uploaded files only through an authenticated, business-scoped lookup."""

from pathlib import PurePosixPath

from django.conf import settings
from django.core.files.storage import default_storage
from django.http import FileResponse, Http404
from django.urls import path
from drf_spectacular.utils import extend_schema
from rest_framework.decorators import api_view, permission_classes
from rest_framework.request import Request

from apps.accounts.permissions import HasActiveBusinessMembership, get_permissions_for_role
from apps.catalog.models import Product
from apps.finance.models import Expense
from config.urls import urlpatterns as base_patterns


@extend_schema(exclude=True)
@api_view(["GET"])
@permission_classes([HasActiveBusinessMembership])
def private_media(request: Request, name: str) -> FileResponse:
    if not settings.MEDIA_UPLOADS_ENABLED or ".." in PurePosixPath(name).parts or "\\" in name:
        raise Http404
    member = request.active_membership
    permissions = get_permissions_for_role(member.role)
    business = member.business
    receipt = name.startswith("expenses/receipts/")
    # Compare the stored path exactly even on case-insensitive MySQL collations.
    if receipt:
        allowed = permissions["manage_expenses"] and name in Expense.objects.filter(
            business=business, receipt_attachment=name
        ).values_list("receipt_attachment", flat=True)
    elif name.startswith("products/images/"):
        allowed = permissions["view_products"] and name in Product.objects.filter(
            business=business, image=name
        ).values_list("image", flat=True)
    else:
        allowed = bool(business.logo and business.logo.name == name)
    if not allowed:
        raise Http404
    try:
        stream = default_storage.open(name, "rb")
    except FileNotFoundError as exc:
        raise Http404 from exc
    response = FileResponse(stream, as_attachment=receipt, filename=PurePosixPath(name).name)
    response["Cache-Control"] = "private, no-store"
    response["Content-Security-Policy"] = "default-src 'none'; sandbox"
    return response


urlpatterns = [*base_patterns, path("media/<path:name>", private_media)]
