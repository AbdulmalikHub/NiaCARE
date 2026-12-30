import Link from 'next/link'
import type { Metadata } from 'next'
import { requireUser } from '@/lib/auth'
import { all, get } from '@/lib/db'
import { fmtDateTime } from '@/lib/dates'
import { PERMISSIONS, roleLabel } from '@/lib/constants'
import { changePassword, updateProfile } from '@/app/actions/admin'
import { SubmitButton } from '@/components/form'
import { Flash } from '@/components/flash'
import { Badge, Card, DetailRow, PageHeader, SectionTitle, btn } from '@/components/ui'
import type { SP } from '@/lib/params'

export const metadata: Metadata = { title: 'My profile · NiaCare' }

export default async function ProfilePage({ searchParams }: { searchParams: Promise<SP> }) {
  const user = await requireUser()
  const sp = await searchParams
  const row = get<{ last_login_at: string | null; created_at: string }>('SELECT last_login_at, created_at FROM users WHERE id = ?', user.id)
  const branches = all<{ name: string }>(
    `SELECT b.name FROM user_branches ub JOIN branches b ON b.id = ub.branch_id WHERE ub.user_id = ? ORDER BY b.name`, user.id,
  )
  const perms = PERMISSIONS.filter((p) => user.permissions.includes(p.key))

  return (
    <div className="mx-auto max-w-4xl">
      <PageHeader title="My Profile" description="Your account details, role permissions and password." />
      <Flash sp={sp} />
      <div className="grid gap-4 lg:grid-cols-2">
        <Card className="p-5">
          <SectionTitle title="Account" />
          <dl className="mt-3 divide-y divide-border">
            <DetailRow label="Name">{user.fullName}</DetailRow>
            <DetailRow label="Email">{user.email}</DetailRow>
            <DetailRow label="Role">{roleLabel(user.role)}{user.title ? ` · ${user.title}` : ''}</DetailRow>
            <DetailRow label="Practice">{user.practiceName}</DetailRow>
            <DetailRow label="Branches">{branches.length === 0 ? 'All branches' : branches.map((b) => b.name).join(', ')}</DetailRow>
            <DetailRow label="Last sign-in">{fmtDateTime(row?.last_login_at)}</DetailRow>
            <DetailRow label="Account created">{fmtDateTime(row?.created_at)}</DetailRow>
          </dl>
          <p className="mt-3 text-xs text-muted-foreground">Need a different role or branch? Ask your Facility Owner to update your access in Users &amp; Roles.</p>
        </Card>

        <div className="flex flex-col gap-4">
          <Card className="p-5">
            <SectionTitle title="Update name" />
            <form action={updateProfile} className="mt-3 flex flex-col gap-3">
              <div>
                <label htmlFor="full_name" className="label">Full name</label>
                <input id="full_name" name="full_name" defaultValue={user.fullName} required minLength={3} className="field" />
              </div>
              <SubmitButton pendingLabel="Saving…">Save name</SubmitButton>
            </form>
          </Card>
          <Card className="p-5">
            <SectionTitle title="Change password" description="Use at least 8 characters. Changing your password keeps this session signed in." />
            <form action={changePassword} className="mt-3 flex flex-col gap-3">
              <div><label htmlFor="current_password" className="label">Current password</label><input id="current_password" name="current_password" type="password" required className="field" autoComplete="current-password" /></div>
              <div><label htmlFor="new_password" className="label">New password</label><input id="new_password" name="new_password" type="password" required minLength={8} className="field" autoComplete="new-password" /></div>
              <div><label htmlFor="confirm_password" className="label">Confirm new password</label><input id="confirm_password" name="confirm_password" type="password" required minLength={8} className="field" autoComplete="new-password" /></div>
              <SubmitButton pendingLabel="Updating…">Update password</SubmitButton>
            </form>
          </Card>
        </div>
      </div>

      <Card className="mt-4 p-5">
        <SectionTitle title="What your role can do" description="Permissions are set by the Facility Owner for each role." action={<Badge tone="primary">{perms.length} permissions</Badge>} />
        <ul className="mt-3 grid gap-1.5 sm:grid-cols-2">
          {perms.map((p) => (
            <li key={p.key} className="text-sm text-foreground"><span className="mr-1.5 text-success">●</span>{p.label}</li>
          ))}
          {perms.length === 0 ? <li className="text-sm text-muted-foreground">No workspace permissions assigned.</li> : null}
        </ul>
      </Card>
      <p className="mt-4 text-xs text-muted-foreground"><Link href={`/notifications`} className={btn.ghost}>View my notifications</Link></p>
    </div>
  )
}
