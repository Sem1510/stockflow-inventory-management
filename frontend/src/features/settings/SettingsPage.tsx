import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  Bell,
  Building2,
  CheckCheck,
  KeyRound,
  LogOut,
  Monitor,
  Moon,
  Palette,
  ReceiptText,
  Shield,
  Sun,
} from 'lucide-react'
import { useState } from 'react'

import { FormField } from '@/components/shared/FormField'
import { DashboardSkeleton } from '@/components/shared/LoadingSkeleton'
import { useToast } from '@/components/shared/NotificationToast'
import { PageHeader } from '@/components/shared/PageHeader'
import { StatusBadge } from '@/components/shared/StatusBadge'
import { useTheme, type ThemeMode } from '@/components/ThemeProvider'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { useAuth } from '@/hooks/useAuth'
import {
  changeOwnPassword,
  fetchActiveSessions,
  fetchBusinessSettings,
  fetchNotifications,
  markAllNotificationsRead,
  markNotificationRead,
  revokeOtherSessions,
  updateBusinessSettings,
  updatePersonalProfile,
} from '@/services/adminService'
import type { BusinessSettingsResponse } from '@/types/admin'
import { formatDateTimeIST } from '@/utils/formatters'

type SettingsTabKey = 'profile' | 'invoice' | 'appearance' | 'notifications' | 'security'

export function SettingsPage() {
  const { auth, hasPermission } = useAuth()
  const canManageBusinessSettings = hasPermission('manage_settings')
  const [selectedTab, setSelectedTab] = useState<SettingsTabKey | null>(null)

  const defaultTab: SettingsTabKey = canManageBusinessSettings ? 'profile' : 'security'
  const activeTab = selectedTab ?? defaultTab

  const settingsQuery = useQuery({
    queryKey: ['settings', 'business'],
    queryFn: fetchBusinessSettings,
    enabled: canManageBusinessSettings,
  })

  const tabs: { key: SettingsTabKey; label: string; icon: typeof Building2; ownerOnly?: boolean }[] =
    [
      { key: 'profile', label: 'Business Profile', icon: Building2, ownerOnly: true },
      { key: 'invoice', label: 'Invoice Settings', icon: ReceiptText, ownerOnly: true },
      { key: 'appearance', label: 'Appearance', icon: Palette },
      { key: 'notifications', label: 'Notifications', icon: Bell, ownerOnly: true },
      { key: 'security', label: 'Account & Security', icon: Shield },
    ]

  const visibleTabs = tabs.filter((t) => !t.ownerOnly || canManageBusinessSettings)

  return (
    <div className="space-y-6">
      <PageHeader
        title="Settings"
        subtitle={
          auth?.active_business
            ? `Configure workspace preferences, billing rules, alerts, and account security for ${auth.active_business.name}`
            : 'Manage your workspace and security preferences'
        }
      />

      <div
        role="tablist"
        aria-label="Settings sections"
        className="flex flex-wrap gap-2 border-b border-border pb-3"
      >
        {visibleTabs.map((tab) => {
          const Icon = tab.icon
          const selected = activeTab === tab.key
          return (
            <button
              key={tab.key}
              type="button"
              role="tab"
              aria-selected={selected}
              onClick={() => setSelectedTab(tab.key)}
              className={`inline-flex items-center gap-2 rounded-[8px] px-3.5 py-2 text-sm font-medium transition-colors ${
                selected
                  ? 'bg-primary text-primary-foreground'
                  : 'bg-card text-muted-foreground hover:bg-muted hover:text-foreground'
              }`}
            >
              <Icon className="h-4 w-4" />
              {tab.label}
            </button>
          )
        })}
      </div>

      {canManageBusinessSettings && settingsQuery.isLoading && (activeTab === 'profile' || activeTab === 'invoice' || activeTab === 'notifications') ? (
        <DashboardSkeleton />
      ) : null}

      {activeTab === 'profile' && canManageBusinessSettings && settingsQuery.data ? (
        <BusinessProfileTab
          key={`biz-profile-${settingsQuery.data.settings.updated_at}`}
          data={settingsQuery.data}
        />
      ) : null}

      {activeTab === 'invoice' && canManageBusinessSettings && settingsQuery.data ? (
        <InvoiceSettingsTab
          key={`inv-settings-${settingsQuery.data.settings.updated_at}`}
          data={settingsQuery.data}
        />
      ) : null}

      {activeTab === 'appearance' ? (
        <AppearanceTab
          canPersistBusiness={canManageBusinessSettings}
          data={settingsQuery.data}
        />
      ) : null}

      {activeTab === 'notifications' && canManageBusinessSettings && settingsQuery.data ? (
        <NotificationsTab
          key={`notif-settings-${settingsQuery.data.settings.updated_at}`}
          data={settingsQuery.data}
        />
      ) : null}

      {activeTab === 'security' ? <AccountSecurityTab /> : null}
    </div>
  )
}

function BusinessProfileTab({ data }: { data: BusinessSettingsResponse }) {
  const { notify } = useToast()
  const queryClient = useQueryClient()

  const [name, setName] = useState(data.business.name)
  const [email, setEmail] = useState(data.business.email)
  const [phone, setPhone] = useState(data.business.phone)
  const [address, setAddress] = useState(data.business.address)
  const [gstNumber, setGstNumber] = useState(data.business.gst_number)
  const [currency, setCurrency] = useState(data.business.currency)
  const [timezone, setTimezone] = useState(data.settings.timezone)
  const [logoFile, setLogoFile] = useState<File | null>(null)
  const [removeLogo, setRemoveLogo] = useState(false)

  const mutation = useMutation({
    mutationFn: () => {
      if (logoFile) {
        const fd = new FormData()
        fd.append('name', name.trim())
        fd.append('email', email.trim())
        fd.append('phone', phone.trim())
        fd.append('address', address.trim())
        fd.append('gst_number', gstNumber.trim())
        fd.append('currency', currency.trim().toUpperCase())
        fd.append('timezone', timezone.trim())
        fd.append('logo', logoFile)
        return updateBusinessSettings(fd)
      }
      return updateBusinessSettings({
        name: name.trim(),
        email: email.trim(),
        phone: phone.trim(),
        address: address.trim(),
        gst_number: gstNumber.trim(),
        currency: currency.trim().toUpperCase(),
        timezone: timezone.trim(),
        remove_logo: removeLogo,
      })
    },
    onSuccess: () => {
      notify({ variant: 'success', title: 'Business profile saved' })
      void queryClient.invalidateQueries({ queryKey: ['settings'] })
      void queryClient.invalidateQueries({ queryKey: ['auth', 'me'] })
      void queryClient.invalidateQueries({ queryKey: ['audit-logs'] })
    },
    onError: (err) => {
      notify({
        variant: 'error',
        title: 'Save failed',
        description: err instanceof Error ? err.message : 'Unable to update profile',
      })
    },
  })

  return (
    <Card>
      <CardHeader>
        <CardTitle>Business Profile</CardTitle>
        <CardDescription>
          Organization details printed on new invoices. Historical invoices remain locked to their
          original snapshots.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="grid gap-4 sm:grid-cols-2">
          <FormField htmlFor="bp-name" label="Business Name" required>
            <Input id="bp-name" value={name} onChange={(e) => setName(e.target.value)} />
          </FormField>
          <FormField htmlFor="bp-phone" label="Phone">
            <Input id="bp-phone" value={phone} onChange={(e) => setPhone(e.target.value)} />
          </FormField>
          <FormField htmlFor="bp-email" label="Email">
            <Input
              id="bp-email"
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
          </FormField>
          <FormField htmlFor="bp-gst" label="GST / Tax ID (Optional)">
            <Input
              id="bp-gst"
              value={gstNumber}
              onChange={(e) => setGstNumber(e.target.value)}
            />
          </FormField>
          <FormField htmlFor="bp-currency" label="Currency" required>
            <Input
              id="bp-currency"
              maxLength={3}
              value={currency}
              onChange={(e) => setCurrency(e.target.value.toUpperCase())}
            />
          </FormField>
          <FormField htmlFor="bp-tz" label="Business Timezone" required>
            <select
              id="bp-tz"
              value={timezone}
              onChange={(e) => setTimezone(e.target.value)}
              className="flex h-9 w-full rounded-[8px] border border-input bg-card px-3 text-sm"
            >
              <option value="Asia/Kolkata">Asia/Kolkata (IST)</option>
              <option value="UTC">UTC</option>
              <option value="Asia/Dubai">Asia/Dubai</option>
              <option value="Asia/Singapore">Asia/Singapore</option>
            </select>
          </FormField>
        </div>

        <FormField htmlFor="bp-address" label="Business Address">
          <textarea
            id="bp-address"
            rows={2}
            value={address}
            onChange={(e) => setAddress(e.target.value)}
            className="flex w-full rounded-[8px] border border-input bg-card px-3 py-2 text-sm"
          />
        </FormField>

        <div className="space-y-2 rounded-[10px] border border-border bg-muted/20 p-4">
          <FormField htmlFor="bp-logo" label="Business Logo" hint="PNG/JPG up to 3 MB">
            <Input
              id="bp-logo"
              type="file"
              accept=".png,.jpg,.jpeg,.webp"
              onChange={(e) => {
                setLogoFile(e.target.files?.[0] ?? null)
                setRemoveLogo(false)
              }}
            />
          </FormField>
          {data.business.logo && !removeLogo ? (
            <div className="flex items-center gap-3 pt-1">
              <img
                src={data.business.logo}
                alt="Current business logo"
                className="h-12 w-12 rounded border border-border object-contain bg-white"
              />
              <Button type="button" size="sm" variant="outline" onClick={() => setRemoveLogo(true)}>
                Remove Current Logo
              </Button>
            </div>
          ) : null}
        </div>

        <div className="flex justify-end">
          <Button disabled={mutation.isPending} onClick={() => mutation.mutate()}>
            {mutation.isPending ? 'Saving...' : 'Save Business Profile'}
          </Button>
        </div>
      </CardContent>
    </Card>
  )
}

function InvoiceSettingsTab({ data }: { data: BusinessSettingsResponse }) {
  const { notify } = useToast()
  const queryClient = useQueryClient()

  const [prefix, setPrefix] = useState(data.settings.invoice_prefix)
  const [footer, setFooter] = useState(data.settings.invoice_footer)
  const [taxEnabled, setTaxEnabled] = useState(data.settings.tax_enabled)
  const [pricesIncludeTax, setPricesIncludeTax] = useState(data.settings.prices_include_tax)
  const [defaultTaxRate, setDefaultTaxRate] = useState(data.settings.default_tax_rate)
  const [taxLabel, setTaxLabel] = useState(data.settings.tax_label)
  const [showLogo, setShowLogo] = useState(data.settings.preferences.invoice.show_logo_on_invoice)
  const [receiptLayout, setReceiptLayout] = useState<'a4' | 'thermal'>(
    data.settings.preferences.invoice.receipt_layout,
  )

  const mutation = useMutation({
    mutationFn: () =>
      updateBusinessSettings({
        invoice_prefix: prefix.trim().toUpperCase(),
        invoice_footer: footer,
        tax_enabled: taxEnabled,
        prices_include_tax: pricesIncludeTax,
        default_tax_rate: Number(defaultTaxRate || 0).toFixed(2),
        tax_label: taxLabel.trim() || 'Tax',
        preferences: {
          invoice: {
            show_logo_on_invoice: showLogo,
            receipt_layout: receiptLayout,
          },
        },
      }),
    onSuccess: () => {
      notify({ variant: 'success', title: 'Invoice settings updated' })
      void queryClient.invalidateQueries({ queryKey: ['settings'] })
      void queryClient.invalidateQueries({ queryKey: ['auth', 'me'] })
      void queryClient.invalidateQueries({ queryKey: ['audit-logs'] })
    },
    onError: (err) => {
      notify({
        variant: 'error',
        title: 'Save failed',
        description: err instanceof Error ? err.message : 'Unable to save invoice settings',
      })
    },
  })

  return (
    <Card>
      <CardHeader>
        <CardTitle>Invoice &amp; Tax Settings</CardTitle>
        <CardDescription>
          Next invoice counter is strictly monotonic (#{data.settings.invoice_sequence + 1}) so
          prefix changes never duplicate historical invoice numbers or alter saved invoices.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="grid gap-4 sm:grid-cols-2">
          <FormField
            htmlFor="inv-prefix"
            label="Invoice Prefix"
            required
            hint={`Current issued count: ${data.settings.invoice_sequence} (read-only)`}
          >
            <Input
              id="inv-prefix"
              value={prefix}
              onChange={(e) => setPrefix(e.target.value.toUpperCase())}
            />
          </FormField>

          <FormField htmlFor="inv-layout" label="Default Receipt Layout">
            <select
              id="inv-layout"
              value={receiptLayout}
              onChange={(e) => setReceiptLayout(e.target.value as 'a4' | 'thermal')}
              className="flex h-9 w-full rounded-[8px] border border-input bg-card px-3 text-sm"
            >
              <option value="a4">A4 Standard PDF Invoice</option>
              <option value="thermal">80mm Thermal POS Receipt</option>
            </select>
          </FormField>

          <FormField
            htmlFor="inv-tax-label"
            label="Configurable Tax Label"
            hint="Displayed on invoices without claiming verified GST portal compliance"
          >
            <Input
              id="inv-tax-label"
              value={taxLabel}
              onChange={(e) => setTaxLabel(e.target.value)}
            />
          </FormField>

          <FormField htmlFor="inv-tax-rate" label="Default Tax Rate (%)">
            <Input
              id="inv-tax-rate"
              type="number"
              min="0"
              max="100"
              step="0.01"
              value={defaultTaxRate}
              onChange={(e) => setDefaultTaxRate(e.target.value)}
            />
          </FormField>
        </div>

        <FormField htmlFor="inv-footer" label="Invoice Footer">
          <textarea
            id="inv-footer"
            rows={2}
            placeholder="Thank you for your business!"
            value={footer}
            onChange={(e) => setFooter(e.target.value)}
            className="flex w-full rounded-[8px] border border-input bg-card px-3 py-2 text-sm"
          />
        </FormField>

        <div className="space-y-2.5 rounded-[10px] border border-border bg-muted/20 p-4 text-sm">
          <label className="flex items-center gap-2.5">
            <input
              type="checkbox"
              checked={taxEnabled}
              onChange={(e) => setTaxEnabled(e.target.checked)}
              className="h-4 w-4 accent-primary"
            />
            <span>Enable configurable tax calculation on POS checkouts</span>
          </label>
          <label className="flex items-center gap-2.5">
            <input
              type="checkbox"
              checked={pricesIncludeTax}
              onChange={(e) => setPricesIncludeTax(e.target.checked)}
              className="h-4 w-4 accent-primary"
            />
            <span>Mark catalog selling prices as tax-inclusive reference</span>
          </label>
          <label className="flex items-center gap-2.5">
            <input
              type="checkbox"
              checked={showLogo}
              onChange={(e) => setShowLogo(e.target.checked)}
              className="h-4 w-4 accent-primary"
            />
            <span>Show business logo on printed A4 PDF invoices</span>
          </label>
        </div>

        <div className="flex justify-end">
          <Button disabled={mutation.isPending} onClick={() => mutation.mutate()}>
            {mutation.isPending ? 'Saving...' : 'Save Invoice Settings'}
          </Button>
        </div>
      </CardContent>
    </Card>
  )
}

function AppearanceTab({
  canPersistBusiness,
  data,
}: {
  canPersistBusiness: boolean
  data?: BusinessSettingsResponse
}) {
  const { theme, setTheme, sidebarCollapsed, setSidebarCollapsed } = useTheme()
  const { notify } = useToast()
  const queryClient = useQueryClient()

  const saveMutation = useMutation({
    mutationFn: () =>
      updateBusinessSettings({
        preferences: {
          appearance: {
            theme_mode: theme,
            sidebar_collapsed: sidebarCollapsed,
          },
        },
      }),
    onSuccess: () => {
      notify({ variant: 'success', title: 'Appearance defaults saved' })
      void queryClient.invalidateQueries({ queryKey: ['settings'] })
    },
  })

  const modes: { value: ThemeMode; label: string; icon: typeof Sun }[] = [
    { value: 'light', label: 'Light Mode', icon: Sun },
    { value: 'dark', label: 'Dark Mode', icon: Moon },
    { value: 'system', label: 'System Default', icon: Monitor },
  ]

  return (
    <Card>
      <CardHeader>
        <CardTitle>Appearance</CardTitle>
        <CardDescription>
          Choose color theme and sidebar layout preference. Changes take effect immediately.
          {data ? ` Business default: ${data.settings.preferences.appearance.theme_mode}.` : ''}
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-5">
        <div className="grid gap-3 sm:grid-cols-3">
          {modes.map((m) => {
            const Icon = m.icon
            const active = theme === m.value
            return (
              <button
                key={m.value}
                type="button"
                onClick={() => setTheme(m.value)}
                className={`flex items-center gap-3 rounded-[10px] border p-4 text-left transition-colors ${
                  active
                    ? 'border-primary bg-primary/10 text-primary'
                    : 'border-border bg-card hover:bg-muted'
                }`}
              >
                <Icon className="h-5 w-5" />
                <span className="text-sm font-medium">{m.label}</span>
              </button>
            )
          })}
        </div>

        <label className="flex items-center justify-between rounded-[10px] border border-border p-4 text-sm">
          <div>
            <p className="font-medium text-foreground">Collapsed Sidebar Preference</p>
            <p className="text-xs text-muted-foreground">
              Keep desktop navigation compact (72px) instead of expanded (248px)
            </p>
          </div>
          <input
            type="checkbox"
            checked={sidebarCollapsed}
            onChange={(e) => setSidebarCollapsed(e.target.checked)}
            className="h-4 w-4 accent-primary"
          />
        </label>

        {canPersistBusiness ? (
          <div className="flex justify-end">
            <Button disabled={saveMutation.isPending} onClick={() => saveMutation.mutate()}>
              {saveMutation.isPending ? 'Saving...' : 'Save Workspace Appearance Default'}
            </Button>
          </div>
        ) : null}
      </CardContent>
    </Card>
  )
}

function NotificationsTab({ data }: { data: BusinessSettingsResponse }) {
  const { notify } = useToast()
  const queryClient = useQueryClient()

  const prefs = data.settings.preferences.notifications
  const [lowStock, setLowStock] = useState(prefs.low_stock_alerts)
  const [purchaseAlerts, setPurchaseAlerts] = useState(prefs.purchase_alerts)
  const [outstandingAlerts, setOutstandingAlerts] = useState(prefs.outstanding_payment_alerts)

  const notifQuery = useQuery({
    queryKey: ['notifications', 'list'],
    queryFn: () => fetchNotifications(1),
  })

  const saveMutation = useMutation({
    mutationFn: () =>
      updateBusinessSettings({
        preferences: {
          notifications: {
            low_stock_alerts: lowStock,
            purchase_alerts: purchaseAlerts,
            outstanding_payment_alerts: outstandingAlerts,
          },
        },
      }),
    onSuccess: () => {
      notify({ variant: 'success', title: 'Notification preferences saved' })
      void queryClient.invalidateQueries({ queryKey: ['settings'] })
      void queryClient.invalidateQueries({ queryKey: ['notifications'] })
      void queryClient.invalidateQueries({ queryKey: ['dashboard'] })
    },
  })

  const markOneMutation = useMutation({
    mutationFn: (id: number) => markNotificationRead(id),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['notifications'] })
      void queryClient.invalidateQueries({ queryKey: ['dashboard'] })
    },
  })

  const markAllMutation = useMutation({
    mutationFn: () => markAllNotificationsRead(),
    onSuccess: () => {
      notify({ variant: 'success', title: 'All notifications marked read' })
      void queryClient.invalidateQueries({ queryKey: ['notifications'] })
      void queryClient.invalidateQueries({ queryKey: ['dashboard'] })
    },
  })

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader>
          <CardTitle>Alert Preferences</CardTitle>
          <CardDescription>
            Control which operational alerts appear in your notification feed.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-3 text-sm">
          <label className="flex items-center justify-between rounded-[8px] border border-border p-3">
            <span>Low-stock &amp; out-of-stock alerts</span>
            <input
              type="checkbox"
              checked={lowStock}
              onChange={(e) => setLowStock(e.target.checked)}
              className="h-4 w-4 accent-primary"
            />
          </label>
          <label className="flex items-center justify-between rounded-[8px] border border-border p-3">
            <span>Purchase order &amp; goods receipt alerts</span>
            <input
              type="checkbox"
              checked={purchaseAlerts}
              onChange={(e) => setPurchaseAlerts(e.target.checked)}
              className="h-4 w-4 accent-primary"
            />
          </label>
          <label className="flex items-center justify-between rounded-[8px] border border-border p-3">
            <span>Outstanding customer &amp; supplier payment alerts</span>
            <input
              type="checkbox"
              checked={outstandingAlerts}
              onChange={(e) => setOutstandingAlerts(e.target.checked)}
              className="h-4 w-4 accent-primary"
            />
          </label>

          <div className="flex justify-end pt-2">
            <Button disabled={saveMutation.isPending} onClick={() => saveMutation.mutate()}>
              {saveMutation.isPending ? 'Saving...' : 'Save Alert Settings'}
            </Button>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="flex flex-row items-center justify-between">
          <div>
            <CardTitle className="text-base">Recent Alerts</CardTitle>
            <CardDescription>Real alerts triggered by inventory and return events</CardDescription>
          </div>
          <Button
            size="sm"
            variant="outline"
            disabled={markAllMutation.isPending}
            onClick={() => markAllMutation.mutate()}
          >
            <CheckCheck className="h-3.5 w-3.5" />
            Mark All Read
          </Button>
        </CardHeader>
        <CardContent>
          {(notifQuery.data?.results ?? []).length === 0 ? (
            <p className="text-sm text-muted-foreground">No notifications to display.</p>
          ) : (
            <div className="divide-y divide-border rounded-[10px] border border-border">
              {(notifQuery.data?.results ?? []).map((n) => (
                <div key={n.id} className="flex items-center justify-between gap-3 p-3 text-sm">
                  <div>
                    <p className={n.is_read ? 'text-muted-foreground' : 'font-medium text-foreground'}>
                      {n.message}
                    </p>
                    <p className="text-xs text-muted-foreground tabular-nums">
                      {n.notification_type} · {formatDateTimeIST(n.created_at)}
                    </p>
                  </div>
                  {!n.is_read ? (
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => markOneMutation.mutate(n.id)}
                    >
                      Mark Read
                    </Button>
                  ) : (
                    <StatusBadge status="COMPLETED" label="Read" tone="neutral" />
                  )}
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  )
}

function AccountSecurityTab() {
  const { auth, logout, isLoggingOut } = useAuth()
  const { notify } = useToast()
  const queryClient = useQueryClient()

  const [name, setName] = useState(auth?.user.name ?? '')
  const [phone, setPhone] = useState(auth?.user.phone ?? '')

  const [currentPassword, setCurrentPassword] = useState('')
  const [newPassword, setNewPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')

  const sessionsQuery = useQuery({
    queryKey: ['auth', 'sessions'],
    queryFn: fetchActiveSessions,
  })

  const profileMutation = useMutation({
    mutationFn: () => updatePersonalProfile({ name: name.trim(), phone: phone.trim() }),
    onSuccess: () => {
      notify({ variant: 'success', title: 'Personal profile updated' })
      void queryClient.invalidateQueries({ queryKey: ['auth', 'me'] })
    },
    onError: (err) => {
      notify({
        variant: 'error',
        title: 'Profile update failed',
        description: err instanceof Error ? err.message : 'Request failed',
      })
    },
  })

  const passwordMutation = useMutation({
    mutationFn: () =>
      changeOwnPassword({
        current_password: currentPassword,
        new_password: newPassword,
        confirm_password: confirmPassword,
      }),
    onSuccess: () => {
      notify({ variant: 'success', title: 'Password updated successfully' })
      setCurrentPassword('')
      setNewPassword('')
      setConfirmPassword('')
      void queryClient.invalidateQueries({ queryKey: ['audit-logs'] })
    },
    onError: (err) => {
      notify({
        variant: 'error',
        title: 'Password change failed',
        description: err instanceof Error ? err.message : 'Check your current password',
      })
    },
  })

  const revokeMutation = useMutation({
    mutationFn: revokeOtherSessions,
    onSuccess: (res) => {
      notify({
        variant: 'success',
        title: 'Other sessions signed out',
        description: `${res.revoked_count} other session(s) terminated.`,
      })
      void queryClient.invalidateQueries({ queryKey: ['auth', 'sessions'] })
    },
  })

  return (
    <div className="grid gap-6 lg:grid-cols-2">
      <Card>
        <CardHeader>
          <CardTitle>Personal Profile</CardTitle>
          <CardDescription>Signed in as {auth?.user.email}</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <FormField htmlFor="sec-name" label="Full Name" required>
            <Input id="sec-name" value={name} onChange={(e) => setName(e.target.value)} />
          </FormField>
          <FormField htmlFor="sec-phone" label="Phone">
            <Input id="sec-phone" value={phone} onChange={(e) => setPhone(e.target.value)} />
          </FormField>
          <div className="flex justify-end">
            <Button disabled={profileMutation.isPending} onClick={() => profileMutation.mutate()}>
              {profileMutation.isPending ? 'Saving...' : 'Save Profile'}
            </Button>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <KeyRound className="h-4 w-4 text-primary" />
            Change Password
          </CardTitle>
          <CardDescription>Update your account password securely.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          <FormField htmlFor="sec-cur-pw" label="Current Password" required>
            <Input
              id="sec-cur-pw"
              type="password"
              value={currentPassword}
              onChange={(e) => setCurrentPassword(e.target.value)}
            />
          </FormField>
          <FormField htmlFor="sec-new-pw" label="New Password" required>
            <Input
              id="sec-new-pw"
              type="password"
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
            />
          </FormField>
          <FormField htmlFor="sec-conf-pw" label="Confirm New Password" required>
            <Input
              id="sec-conf-pw"
              type="password"
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
            />
          </FormField>
          <div className="flex justify-end">
            <Button
              disabled={
                passwordMutation.isPending ||
                !currentPassword ||
                !newPassword ||
                newPassword !== confirmPassword
              }
              onClick={() => passwordMutation.mutate()}
            >
              {passwordMutation.isPending ? 'Updating...' : 'Update Password'}
            </Button>
          </div>
        </CardContent>
      </Card>

      <Card className="lg:col-span-2">
        <CardHeader className="flex flex-wrap flex-row items-center justify-between gap-2">
          <div>
            <CardTitle>Session Management</CardTitle>
            <CardDescription>
              Active authenticated Django sessions for your account.
            </CardDescription>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button
              variant="outline"
              disabled={revokeMutation.isPending}
              onClick={() => revokeMutation.mutate()}
            >
              Sign Out Other Sessions
            </Button>
            <Button
              variant="destructive"
              disabled={isLoggingOut}
              onClick={() => void logout()}
            >
              <LogOut className="h-4 w-4" />
              {isLoggingOut ? 'Signing out...' : 'Sign Out'}
            </Button>
          </div>
        </CardHeader>
        <CardContent>
          <div className="divide-y divide-border rounded-[10px] border border-border">
            {(sessionsQuery.data?.results ?? []).map((s, idx) => (
              <div key={`${s.session_hint}-${idx}`} className="flex items-center justify-between p-3 text-sm">
                <div>
                  <div className="flex items-center gap-2 font-medium tabular-nums">
                    <span>Session {s.session_hint}</span>
                    {s.is_current ? <StatusBadge status="ACTIVE" label="Current Session" tone="success" /> : null}
                  </div>
                  <p className="text-xs text-muted-foreground tabular-nums">
                    Expires {formatDateTimeIST(s.expire_date)}
                  </p>
                </div>
              </div>
            ))}
            {(sessionsQuery.data?.results ?? []).length === 0 ? (
              <div className="p-3 text-sm text-muted-foreground">Current browser session active.</div>
            ) : null}
          </div>
        </CardContent>
      </Card>
    </div>
  )
}
