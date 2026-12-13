import { apiRequest } from '@/services/apiClient'
import type {
  AcceptInvitationPayload,
  AuthContextResponse,
  BusinessMembershipSummary,
  ForgotPasswordPayload,
  InvitationDetailsResponse,
  LoginPayload,
  PlatformBusinessSummary,
  RegisterBusinessPayload,
  ResetPasswordPayload,
} from '@/types/auth'

export async function fetchCurrentUser(): Promise<AuthContextResponse> {
  return apiRequest<AuthContextResponse>('/api/v1/auth/me/', {
    skipAuthRedirect: true,
  })
}

export async function registerBusiness(
  payload: RegisterBusinessPayload,
): Promise<AuthContextResponse> {
  return apiRequest<AuthContextResponse>('/api/v1/auth/register/', {
    method: 'POST',
    body: payload,
    skipAuthRedirect: true,
  })
}

export async function loginUser(
  payload: LoginPayload,
): Promise<AuthContextResponse> {
  return apiRequest<AuthContextResponse>('/api/v1/auth/login/', {
    method: 'POST',
    body: payload,
    skipAuthRedirect: true,
  })
}

export async function enterDemoWorkspace(): Promise<AuthContextResponse> {
  return apiRequest<AuthContextResponse>('/api/v1/auth/demo/', {
    method: 'POST',
    body: {},
    skipAuthRedirect: true,
  })
}

export async function logoutUser(): Promise<{ detail: string }> {
  return apiRequest<{ detail: string }>('/api/v1/auth/logout/', {
    method: 'POST',
    skipAuthRedirect: true,
  })
}

export async function forgotPassword(
  payload: ForgotPasswordPayload,
): Promise<{ detail: string }> {
  return apiRequest<{ detail: string }>('/api/v1/auth/forgot-password/', {
    method: 'POST',
    body: payload,
    skipAuthRedirect: true,
  })
}

export async function resetPassword(
  payload: ResetPasswordPayload,
): Promise<{ detail: string }> {
  return apiRequest<{ detail: string }>('/api/v1/auth/reset-password/', {
    method: 'POST',
    body: payload,
    skipAuthRedirect: true,
  })
}

export async function inspectInvitation(
  token: string,
): Promise<InvitationDetailsResponse> {
  const params = new URLSearchParams({ token })
  return apiRequest<InvitationDetailsResponse>(
    `/api/v1/auth/accept-invitation/?${params.toString()}`,
    { skipAuthRedirect: true },
  )
}

export async function acceptInvitation(
  payload: AcceptInvitationPayload,
): Promise<AuthContextResponse> {
  return apiRequest<AuthContextResponse>('/api/v1/auth/accept-invitation/', {
    method: 'POST',
    body: payload,
    skipAuthRedirect: true,
  })
}

export async function fetchMyBusinesses(): Promise<{
  active_business_id: number | null
  results: BusinessMembershipSummary[]
}> {
  return apiRequest('/api/v1/businesses/')
}

export async function switchBusiness(
  businessId: number,
): Promise<AuthContextResponse> {
  return apiRequest<AuthContextResponse>('/api/v1/businesses/switch/', {
    method: 'POST',
    body: { business_id: businessId },
  })
}

export async function fetchPlatformBusinesses(): Promise<{
  results: PlatformBusinessSummary[]
}> {
  return apiRequest('/api/v1/platform/businesses/')
}

export async function togglePlatformBusinessStatus(
  businessId: number,
  isActive: boolean,
): Promise<{ id: number; name: string; is_active: boolean }> {
  return apiRequest(`/api/v1/platform/businesses/${businessId}/status/`, {
    method: 'POST',
    body: { is_active: isActive },
  })
}
