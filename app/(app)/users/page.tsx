import Link from 'next/link'
import { headers } from 'next/headers'
import { requirePermission } from '@/lib/auth'
import { all } from '@/lib/db'
import { fmtDate, fmtDateTime } from '@/lib/dates'
import { PERMISSIONS, ROLES, roleLabel } from '@/lib/constants'
import { createResetLink, revokeInvitation, toggleUserActive, updateRolePermissions } from '@/app/actions/admin'
import { updateUserFacilities } from '@/app/actions/facility'
import { AddStaffDialog } from '@/components/add-staff-dialog'
import { SubmitButton, CopyButton } from '@/components/form'
import { Flash } from '@/components/flash'
import { Badge, Card, PageHeader, SectionTitle, TableShell, btn } from '@/components/ui'
import { one, type SP } from '@/lib/params'

function initials(name: string) {
  return name.split(' ').filter(Boolean).slice(0, 2).map((p) => p[0]?.toUpperCase()).join('')
}

export default async function UsersPage({ searchParams }: { searchParams: Promise<SP> }) {
  const user = await requirePermission('users.manage')
  const sp = await searchParams
  const h = await headers()
  const host = h.get('x-forwarded-host') ?? h.get('host') ?? 'localhost:3000'
  const proto = h.get('x-forwarded-proto') ?? (host.startsWith('localhost') ? 'http' : 'https')
  const base = `${proto}://${host}`

  const users = all<{ id: string; full_name: string; email: string; role: string; title: string | null; is_active: number; last_login_at: string | null; created_at: string; branches: string | null; branch_ids: string | null }>(
    `SELECT u.id, u.full_name, u.email, u.role, u.title, u.is_active, u.last_login_at, u.created_at,
       (SELECT GROUP_CONCAT(b.name, ', ') FROM user_branches ub JOIN branches b ON b.id = ub.branch_id WHERE ub.user_id = u.id) AS branches,
       (SELECT GROUP_CONCAT(ub.branch_id) FROM user_branches ub WHERE ub.user_id = u.id) AS branch_ids
     FROM users u WHERE u.practice_id = ? ORDER BY u.is_active DESC, CASE u.role WHEN 'owner' THEN 0 WHEN 'manager' THEN 1 ELSE 2 END, u.created_at`, user.practiceId,
  )
  const branches = all<{ id: string; name: string }>('SELECT id, name FROM branches WHERE practice_id = ? AND is_active = 1 ORDER BY created_at, name', user.practiceId)
  const invitations = all<{ id: string; email: string; full_name: string; role: string; token: string; status: string; expires_at: string; created_at: string; inviter: string | null; branch_ids: string }>(
    `SELECT i.id, i.email, i.full_name, i.role, i.token, i.status, i.expires_at, i.created_at, i.branch_ids, u.full_name AS inviter FROM invitations i LEFT JOIN users u ON u.id = i.created_by
     WHERE i.practice_id = ? AND i.status = 'pending' ORDER BY i.created_at DESC`, user.practiceId,
  )
  const invitationByEmail = new Map(invitations.map((i) => [i.email.toLowerCase(), i]))
  const branchName = new Map(branches.map((b) => [b.id, b.name]))
  const invitedOnly = invitations.filter((i) => !users.some((u) => u.email.toLowerCase() === i.email.toLowerCase()))
  const branchNamesFor = (json: string) => {
    try {
      const ids = JSON.parse(json) as string[]
      const names = ids.map((id) => branchName.get(id)).filter(Boolean)
      return names.length ? names.join(', ') : 'All facilities'
    } catch {
      return 'All facilities'
    }
  }
  const rolePerms = all<{ role: string; permission: string }>('SELECT role, permission FROM role_permissions WHERE practice_id = ? AND allowed = 1', user.practiceId)
  const permByRole = new Map<string, Set<string>>()
  for (const rp of rolePerms) {
    const set = permByRole.get(rp.role) ?? new Set<string>()
    set.add(rp.permission)
    permByRole.set(rp.role, set)
  }
  const activity = all<{ id: string; action: string; actor_name: string | null; detail: string | null; created_at: string }>(
    'SELECT id, action, actor_name, detail, created_at FROM activity_logs WHERE practice_id = ? ORDER BY created_at DESC LIMIT 20', user.practiceId,
  )

  const inviteToken = one(sp, 'invite')
  const resetToken = one(sp, 'reset')
  const groups = Array.from(new Set(PERMISSIONS.map((p) => p.group)))
  const activeCount = users.filter((u) => u.is_active).length

  return (
    <div>
      <PageHeader
        eyebrow="Administration"
        title="Team & Roles"
        description={`${activeCount} active staff member${activeCount === 1 ? '' : 's'} of ${users.length} account${users.length === 1 ? '' : 's'}. Add staff, give them a role and the facilities they work in, and deliver the one-time account creation link. As Facility Owner you decide which facilities each person can see.`}
        actions={<AddStaffDialog branches={branches} />}
      />
      <Flash sp={sp} />

      {inviteToken ? (
        <Card className="mb-4 border-success/30 bg-success-bg/50 p-4">
          <p className="text-sm font-bold text-foreground">Staff member added — share their account creation link</p>
          <p className="mt-1 text-xs text-muted-foreground">The link appears in the team table below. It expires in 7 days and can be used once; the staff member sets their own password when they open it.</p>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <code className="break-all rounded-lg bg-card px-3 py-1.5 text-xs ring-1 ring-border">{`${base}/activate?token=${inviteToken}`}</code>
            <CopyButton value={`${base}/activate?token=${inviteToken}`} label="Copy link" />
          </div>
        </Card>
      ) : null}
      {resetToken ? (
        <Card className="mb-4 border-warning/30 bg-warning-bg/50 p-4">
          <p className="text-sm font-bold text-foreground">Password reset link generated</p>
          <p className="mt-1 text-xs text-muted-foreground">Share this link securely with the team member. It expires in 1 hour and can be used once.</p>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <code className="break-all rounded-lg bg-card px-3 py-1.5 text-xs ring-1 ring-border">{`${base}/reset-password?token=${resetToken}`}</code>
            <CopyButton value={`${base}/reset-password?token=${resetToken}`} label="Copy reset link" />
          </div>
        </Card>
      ) : null}

      <Card className="overflow-hidden">
        <div className="px-5 pt-5">
          <SectionTitle title="Staff members" description="Roles decide what a person can see and do; facilities decide which location’s records they work on. Staff only ever see the facilities assigned to them." />
        </div>
        <TableShell className="mt-4 rounded-none border-x-0 border-b-0">
          <table className="tbl min-w-[980px]">
            <thead>
              <tr>
                <th>Staff member</th><th>Role</th><th>Facilities</th><th>Account link</th><th>Status</th><th><span className="sr-only">Actions</span></th>
              </tr>
            </thead>
            <tbody>
              {invitedOnly.map((i) => {
                const link = `${base}/activate?token=${i.token}`
                const mailto = `mailto:${i.email}?subject=${encodeURIComponent('Create your NIA Quality Care account')}&body=${encodeURIComponent(`Open this link to create your account and choose your password:\n\n${link}\n\nThe link expires on ${fmtDate(i.expires_at)}.`)}`
                return (
                  <tr key={i.id}>
                    <td>
                      <div className="flex items-center gap-3">
                        <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-surface text-xs font-bold text-muted-foreground">{initials(i.full_name)}</span>
                        <div className="min-w-0">
                          <p className="text-sm font-semibold text-foreground">{i.full_name}</p>
                          <p className="truncate text-xs text-muted-foreground">{i.email} · invited {fmtDate(i.created_at)}</p>
                        </div>
                      </div>
                    </td>
                    <td><Badge tone="primary">{roleLabel(i.role)}</Badge></td>
                    <td className="text-xs">{branchNamesFor(i.branch_ids)}</td>
                    <td>
                      <div className="flex flex-wrap items-center gap-1.5">
                        <Badge tone="warning">Pending</Badge>
                        <CopyButton value={link} label="Copy link" />
                        <a href={mailto} className={`${btn.secondary} ${btn.sm}`}>Send link</a>
                      </div>
                      <p className="mt-1 text-[11px] text-muted-foreground">Expires {fmtDate(i.expires_at)}</p>
                    </td>
                    <td>
                      <Badge tone="neutral">Invited</Badge>
                      <p className="mt-1 text-[11px] text-muted-foreground">Account not created yet</p>
                    </td>
                    <td>
                      <form action={revokeInvitation}>
                        <input type="hidden" name="invitation_id" value={i.id} />
                        <input type="hidden" name="returnTo" value="/users" />
                        <SubmitButton variant="ghost" className="!px-2 !py-0.5 !text-[11px]" pendingLabel="…">Revoke</SubmitButton>
                      </form>
                    </td>
                  </tr>
                )
              })}
              {users.map((u) => {
                const invite = invitationByEmail.get(u.email.toLowerCase())
                const link = invite ? `${base}/activate?token=${invite.token}` : ''
                const mailto = invite
                  ? `mailto:${u.email}?subject=${encodeURIComponent('Create your NIA Quality Care account')}&body=${encodeURIComponent(`Open this link to create your account and choose your password:\n\n${link}\n\nThe link expires on ${fmtDate(invite.expires_at)}.`)}`
                  : ''
                return (
                  <tr key={u.id}>
                    <td>
                      <div className="flex items-center gap-3">
                        <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-primary-soft text-xs font-bold text-primary">{initials(u.full_name)}</span>
                        <div className="min-w-0">
                          <p className="text-sm font-semibold text-foreground">
                            {u.full_name}
                            {u.id === user.id ? <span className="ml-1.5 text-xs font-normal text-muted-foreground">(you)</span> : null}
                          </p>
                          <p className="truncate text-xs text-muted-foreground">{u.email}{u.title ? ` · ${u.title}` : ''}</p>
                        </div>
                      </div>
                    </td>
                    <td><Badge tone="primary">{roleLabel(u.role)}</Badge></td>
                    <td className="text-xs">
                      <span className="block">{u.role === 'owner' ? 'All facilities' : (u.branches ?? 'No facility assigned')}</span>
                      {user.role === 'owner' && u.role !== 'owner' ? (
                        <details className="mt-1">
                          <summary className="cursor-pointer text-[11px] font-semibold text-primary hover:underline">Change facilities</summary>
                          <form action={updateUserFacilities} className="mt-2 flex flex-col gap-1.5">
                            <input type="hidden" name="user_id" value={u.id} />
                            {branches.map((b) => (
                              <label key={b.id} className="flex items-center gap-1.5 text-[11px] text-foreground">
                                <input type="checkbox" name="branch_ids" value={b.id} defaultChecked={(u.branch_ids ?? '').split(',').includes(b.id)} className="size-3.5 accent-[var(--primary)]" />
                                {b.name}
                              </label>
                            ))}
                            <SubmitButton variant="secondary" className="!mt-1 !w-max !px-2 !py-1 !text-[11px]" pendingLabel="Saving…">Save facilities</SubmitButton>
                          </form>
                        </details>
                      ) : null}
                    </td>
                    <td>
                      {invite ? (
                        <div className="flex flex-wrap items-center gap-1.5">
                          <Badge tone="warning">Pending</Badge>
                          <CopyButton value={link} label="Copy link" />
                          <a href={mailto} className={`${btn.secondary} ${btn.sm}`}>Send link</a>
                          <form action={revokeInvitation}>
                            <input type="hidden" name="invitation_id" value={invite.id} />
                            <input type="hidden" name="returnTo" value="/users" />
                            <SubmitButton variant="ghost" className="!px-2 !py-1 !text-xs" pendingLabel="…">Revoke</SubmitButton>
                          </form>
                        </div>
                      ) : (
                        <span className="text-xs text-muted-foreground">Active account</span>
                      )}
                    </td>
                    <td>
                      <Badge tone={u.is_active ? 'good' : 'neutral'}>{u.is_active ? 'Active' : 'Deactivated'}</Badge>
                      <p className="mt-1 whitespace-nowrap text-[11px] text-muted-foreground">{u.last_login_at ? `Last sign-in ${fmtDate(u.last_login_at)}` : 'Never signed in'}</p>
                    </td>
                    <td>
                      <div className="flex flex-wrap items-center gap-1.5">
                        {u.is_active ? (
                          <form action={createResetLink}>
                            <input type="hidden" name="user_id" value={u.id} />
                            <input type="hidden" name="returnTo" value="/users" />
                            <SubmitButton variant="ghost" className="!px-2 !py-0.5 !text-[11px]" pendingLabel="…">Reset access</SubmitButton>
                          </form>
                        ) : null}
                        {u.id !== user.id ? (
                          <form action={toggleUserActive}>
                            <input type="hidden" name="user_id" value={u.id} />
                            <input type="hidden" name="returnTo" value="/users" />
                            <SubmitButton variant={u.is_active ? 'ghost' : 'secondary'} className="!px-2 !py-0.5 !text-[11px]" pendingLabel="…">{u.is_active ? 'Deactivate' : 'Activate'}</SubmitButton>
                          </form>
                        ) : null}
                      </div>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </TableShell>
        <p className="border-t border-border px-5 py-3 text-xs text-muted-foreground">
          Pending account links expire seven days after the staff member is added and can be used once. {invitations.length > 0 ? `${invitations.length} link${invitations.length === 1 ? '' : 's'} awaiting activation.` : 'No links awaiting activation.'}
        </p>
      </Card>

      <section className="mt-6">
        <SectionTitle title="Role permissions" description="Tick what each role can do. The Facility Owner role is fixed so the practice always keeps an administrator. Changes apply to every user with that role immediately." className="mb-3" />
        <div className="grid gap-4 lg:grid-cols-2">
          {ROLES.filter((r) => r.id !== 'owner').map((role) => {
            const granted = permByRole.get(role.id) ?? new Set<string>()
            return (
              <Card key={role.id} className="p-5">
                <SectionTitle title={role.label} description={role.blurb} action={<Badge tone="primary">{granted.size} permissions</Badge>} />
                <form action={updateRolePermissions} className="mt-3 flex flex-col gap-3">
                  <input type="hidden" name="role" value={role.id} />
                  <input type="hidden" name="returnTo" value="/users" />
                  {groups.map((group) => (
                    <fieldset key={group}>
                      <legend className="text-[11px] font-bold uppercase tracking-wide text-muted-foreground">{group}</legend>
                      <div className="mt-1 flex flex-col gap-1">
                        {PERMISSIONS.filter((p) => p.group === group).map((p) => (
                          <label key={p.key} className="flex items-start gap-2 text-sm text-foreground">
                            <input type="checkbox" name="permissions" value={p.key} defaultChecked={granted.has(p.key)} className="mt-0.5 size-4 accent-[var(--primary)]" />
                            {p.label}
                          </label>
                        ))}
                      </div>
                    </fieldset>
                  ))}
                  <SubmitButton variant="secondary" className="!w-max" pendingLabel="Saving…">Save permissions</SubmitButton>
                </form>
              </Card>
            )
          })}
          <Card className="p-5">
            <SectionTitle title="Facility Owner" description="Owner permissions are fixed: full intelligence, reports, management actions approval, facilities, finance, users and settings." />
            <ul className="mt-3 flex flex-col gap-1 text-sm">
              {PERMISSIONS.filter((p) => (permByRole.get('owner') ?? new Set()).has(p.key)).map((p) => (
                <li key={p.key} className="text-foreground"><span className="mr-1.5 text-success">●</span>{p.label}</li>
              ))}
            </ul>
          </Card>
        </div>
      </section>

      <Card className="mt-6 p-5">
        <SectionTitle title="Activity log" description="Who changed what, and when. Every administrative and operational action is recorded here." />
        <ul className="mt-3 flex flex-col divide-y divide-border">
          {activity.map((a) => (
            <li key={a.id} className="flex flex-wrap items-start justify-between gap-2 py-2.5">
              <div>
                <p className="text-sm text-foreground">{a.action}</p>
                {a.detail ? <p className="text-xs text-muted-foreground">{a.detail}</p> : null}
              </div>
              <p className="shrink-0 text-xs text-muted-foreground">{a.actor_name ?? 'System'} · {fmtDateTime(a.created_at)}</p>
            </li>
          ))}
        </ul>
        <p className="mt-3 text-xs text-muted-foreground">Showing the 20 most recent entries. <Link href="/reports?report=actions" className={btn.ghost}>Open reports</Link></p>
      </Card>
    </div>
  )
}
