import { headers } from 'next/headers'
import type { Metadata } from 'next'
import { requirePermission } from '@/lib/auth'
import { all } from '@/lib/db'
import { fmtDate, fmtDateTime } from '@/lib/dates'
import { PERMISSIONS, ROLES, roleLabel } from '@/lib/constants'
import { createResetLink, inviteUser, revokeInvitation, toggleUserActive, updateRolePermissions } from '@/app/actions/admin'
import { SubmitButton, CopyButton } from '@/components/form'
import { Flash } from '@/components/flash'
import { Badge, Card, PageHeader, SectionTitle, TableShell, btn } from '@/components/ui'
import { one, type SP } from '@/lib/params'

export const metadata: Metadata = { title: 'Users & Roles · NiaCare' }

export default async function UsersPage({ searchParams }: { searchParams: Promise<SP> }) {
  const user = await requirePermission('users.manage')
  const sp = await searchParams
  const h = await headers()
  const host = h.get('x-forwarded-host') ?? h.get('host') ?? 'localhost:3000'
  const proto = h.get('x-forwarded-proto') ?? (host.startsWith('localhost') ? 'http' : 'https')
  const base = `${proto}://${host}`

  const users = all<{ id: string; full_name: string; email: string; role: string; title: string | null; is_active: number; last_login_at: string | null; created_at: string; branches: string | null }>(
    `SELECT u.id, u.full_name, u.email, u.role, u.title, u.is_active, u.last_login_at, u.created_at,
       (SELECT GROUP_CONCAT(b.name, ', ') FROM user_branches ub JOIN branches b ON b.id = ub.branch_id WHERE ub.user_id = u.id) AS branches
     FROM users u WHERE u.practice_id = ? ORDER BY u.is_active DESC, CASE u.role WHEN 'owner' THEN 0 WHEN 'manager' THEN 1 ELSE 2 END, u.created_at`, user.practiceId,
  )
  const branches = all<{ id: string; name: string }>('SELECT id, name FROM branches WHERE practice_id = ? AND is_active = 1 ORDER BY created_at, name', user.practiceId)
  const invitations = all<{ id: string; email: string; full_name: string; role: string; token: string; status: string; expires_at: string; created_at: string; inviter: string | null }>(
    `SELECT i.id, i.email, i.full_name, i.role, i.token, i.status, i.expires_at, i.created_at, u.full_name AS inviter FROM invitations i LEFT JOIN users u ON u.id = i.created_by
     WHERE i.practice_id = ? AND i.status = 'pending' ORDER BY i.created_at DESC`, user.practiceId,
  )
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

  return (
    <div>
      <PageHeader
        title="Users & Roles"
        description="Invite team members, assign roles and branches, activate or deactivate accounts, reset access and review what each role can do. Every action is recorded in the activity log."
      />
      <Flash sp={sp} />

      {inviteToken ? (
        <Card className="mb-4 border-success/30 bg-success-bg/50 p-4">
          <p className="text-sm font-bold text-foreground">Invitation created — share this activation link</p>
          <p className="mt-1 text-xs text-muted-foreground">Email delivery is not configured in this environment, so copy the link and send it to the team member through your usual channel. It expires in 7 days and can be used once.</p>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <code className="break-all rounded-lg bg-card px-3 py-1.5 text-xs ring-1 ring-border">{`${base}/activate?token=${inviteToken}`}</code>
            <CopyButton value={`${base}/activate?token=${inviteToken}`} label="Copy activation link" />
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

      <div className="grid gap-4 xl:grid-cols-3">
        <Card className="p-5 xl:col-span-2">
          <SectionTitle title="Team members" description={`${users.filter((u) => u.is_active).length} active of ${users.length} accounts.`} />
          <TableShell className="mt-3 border-0">
            <table className="tbl min-w-[760px]">
              <thead><tr><th>Name</th><th>Email</th><th>Role</th><th>Branches</th><th>Last sign-in</th><th>Status</th><th /></tr></thead>
              <tbody>
                {users.map((u) => (
                  <tr key={u.id}>
                    <td className="font-semibold">{u.full_name}{u.id === user.id ? <span className="ml-1 text-xs font-normal text-muted-foreground">(you)</span> : null}</td>
                    <td className="text-xs">{u.email}</td>
                    <td><Badge tone="primary">{roleLabel(u.role)}</Badge></td>
                    <td className="text-xs">{u.branches ?? 'All branches'}</td>
                    <td className="whitespace-nowrap text-xs text-muted-foreground">{u.last_login_at ? fmtDate(u.last_login_at) : 'Never'}</td>
                    <td><Badge tone={u.is_active ? 'good' : 'neutral'}>{u.is_active ? 'Active' : 'Deactivated'}</Badge></td>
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
                ))}
              </tbody>
            </table>
          </TableShell>
        </Card>

        <Card className="p-5">
          <SectionTitle title="Invite a team member" description="The invitation creates an account when the link is opened. Roles decide what the person can see and do." />
          <form action={inviteUser} className="mt-3 flex flex-col gap-3">
            <div><label htmlFor="inv-name" className="label">Full name</label><input id="inv-name" name="full_name" required className="field" placeholder="Dr. Ada Nwosu" /></div>
            <div><label htmlFor="inv-email" className="label">Work email</label><input id="inv-email" type="email" name="email" required className="field" placeholder="name@practice.com" /></div>
            <div>
              <label htmlFor="inv-role" className="label">Role</label>
              <select id="inv-role" name="role" required className="field" defaultValue="coordinator">
                {ROLES.map((r) => <option key={r.id} value={r.id}>{r.label} — {r.blurb}</option>)}
              </select>
            </div>
            <fieldset>
              <legend className="label">Branches</legend>
              <div className="flex flex-col gap-1.5">
                {branches.map((b) => (
                  <label key={b.id} className="flex items-center gap-2 text-sm"><input type="checkbox" name="branch_ids" value={b.id} className="size-4 accent-[var(--primary)]" />{b.name}</label>
                ))}
              </div>
              <p className="mt-1 text-xs text-muted-foreground">Owners see all branches automatically. Other roles only see the branches ticked here.</p>
            </fieldset>
            <SubmitButton pendingLabel="Creating invitation…">Create invitation</SubmitButton>
          </form>
        </Card>
      </div>

      {invitations.length > 0 ? (
        <Card className="mt-4 p-5">
          <SectionTitle title="Pending invitations" description="Invitations awaiting activation in the last 7 days." />
          <ul className="mt-3 flex flex-col divide-y divide-border">
            {invitations.map((i) => (
              <li key={i.id} className="flex flex-wrap items-center justify-between gap-3 py-3 first:pt-0 last:pb-0">
                <div>
                  <p className="text-sm font-semibold text-foreground">{i.full_name} · <span className="font-normal text-muted-foreground">{i.email}</span></p>
                  <p className="text-xs text-muted-foreground">{roleLabel(i.role)} · invited {fmtDate(i.created_at)} by {i.inviter ?? '—'} · expires {fmtDate(i.expires_at)}</p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <CopyButton value={`${base}/activate?token=${i.token}`} label="Copy link" />
                  <form action={revokeInvitation}>
                    <input type="hidden" name="invitation_id" value={i.id} />
                    <input type="hidden" name="returnTo" value="/users" />
                    <SubmitButton variant="danger" className="!px-2.5 !py-1 !text-xs" pendingLabel="…">Revoke</SubmitButton>
                  </form>
                </div>
              </li>
            ))}
          </ul>
        </Card>
      ) : null}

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
            <SectionTitle title="Facility Owner" description="Owner permissions are fixed: full intelligence, reports, management actions approval, practice, users and settings." />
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
        <p className="mt-3 text-xs text-muted-foreground">Showing the 20 most recent entries. <a href="/reports?report=actions" className={btn.ghost}>Open reports</a></p>
      </Card>
    </div>
  )
}
