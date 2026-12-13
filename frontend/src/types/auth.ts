export type BusinessRole = 'OWNER' | 'MANAGER' | 'CASHIER'

export interface AuthUser {
  id: number
  name: string
  email: string
  phone: string
  is_active: boolean
  is_platform_admin: boolean
  last_login: string | null
}

export interface ActiveBusiness {
  id: number
  name: string
  slug: string
  email: string
  phone: string
  address: string
  gst_number: string
  currency: string
  is_demo?: boolean
  is_active: boolean
}

export interface ActiveMembership {
  id: number
  role: BusinessRole
  status: 'INVITED' | 'ACTIVE' | 'SUSPENDED' | 'REVOKED'
  joined_at: string
}

export interface BusinessMembershipSummary {
  id: number
  name: string
  slug: string
  currency: string
  is_demo?: boolean
  role: BusinessRole
  membership_status: string
  is_current?: boolean
  joined_at: string
}

export type PermissionMap = Record<string, boolean>

export interface AuthContextResponse {
  user: AuthUser
  active_business: ActiveBusiness | null
  active_membership: ActiveMembership | null
  businesses: BusinessMembershipSummary[]
  permissions: PermissionMap
}

export interface RegisterBusinessPayload {
  owner_name: string
  email: string
  phone: string
  business_name: string
  business_address: string
  password: string
  confirm_password: string
}

export interface LoginPayload {
  email: string
  password: string
  remember_me: boolean
}

export interface ForgotPasswordPayload {
  email: string
}

export interface ResetPasswordPayload {
  uid: string
  token: string
  new_password: string
  confirm_password: string
}

export interface InvitationDetailsResponse {
  business_name: string
  role: BusinessRole
  email: string
  name: string
  requires_password_setup: boolean
}

export interface AcceptInvitationPayload {
  token: string
  name?: string
  phone?: string
  password?: string
  confirm_password?: string
}

export interface PlatformBusinessSummary {
  id: number
  name: string
  slug: string
  email: string
  phone: string
  currency: string
  is_active: boolean
  member_count: number
  created_at: string
}
