"""Shared DRF exceptions for StockFlow API."""

from rest_framework import status
from rest_framework.exceptions import APIException


class ConflictException(APIException):
    status_code = status.HTTP_409_CONFLICT
    default_detail = "Operation conflicts with existing records or state."
    default_code = "conflict"
