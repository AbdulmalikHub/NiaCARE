'use client'

import { useState } from 'react'
import { UserPlus } from 'lucide-react'
import { Modal } from './modal'
import { SubmitButton } from './form'
import { btn } from './ui'
import { inviteUser } from '@/app/actions/admin'
import { ROLES } from '@/lib/constants'

type Branch = { id: string; name: string }

export function AddStaffDialog({ branches }: { branches: Branch[] }) {
  const [open, setOpen] = useState(false)
  return (
    <>
      <button type="button" className={btn.primary} onClick={() => setOpen(true)}>
        <UserPlus className="size-4" aria-hidden="true" />
        Add staff
      </button>
      <Modal open={open} onClose={() => setOpen(false)} title="Add staff member" width="max-w-lg">
        <form action={inviteUser} className="flex flex-col gap-4">
          <div>
            <label htmlFor="add-staff-name" className="label">Full name</label>
            <input id="add-staff-name" name="full_name" required autoComplete="off" className="field" placeholder="Dr. Adaeze Obi" />
          </div>
          <div>
            <label htmlFor="add-staff-email" className="label">Work email</label>
            <input id="add-staff-email" name="email" type="email" required autoComplete="off" className="field" placeholder="name@practice.com" />
          </div>
          <div>
            <label htmlFor="add-staff-role" className="label">Role</label>
            <select id="add-staff-role" name="role" required defaultValue="coordinator" className="field">
              {ROLES.map((r) => <option key={r.id} value={r.id}>{r.label} — {r.blurb}</option>)}
            </select>
          </div>
          <fieldset>
            <legend className="label">Facilities</legend>
            {branches.length === 0 ? (
              <p className="text-xs text-muted-foreground">No active facilities yet.</p>
            ) : (
              <div className="flex flex-col gap-1.5">
                {branches.map((b) => (
                  <label key={b.id} className="flex items-center gap-2 text-sm text-foreground">
                    <input type="checkbox" name="branch_ids" value={b.id} className="size-4 accent-[var(--primary)]" />
                    {b.name}
                  </label>
                ))}
              </div>
            )}
            <p className="mt-1 text-xs leading-relaxed text-muted-foreground">Facility Owners see every facility. Other roles only see the facilities ticked here — and can change it later from Team & Roles.</p>
          </fieldset>
          <p className="rounded-lg bg-surface px-3 py-2.5 text-xs leading-relaxed text-muted-foreground">
            A one-time account creation link appears in the team table after the staff member is added. Copy it or send it by email. The staff member chooses their own password when they open it; the link is then marked used.
          </p>
          <div className="flex flex-wrap items-center justify-end gap-2 border-t border-border pt-4">
            <button type="button" className={btn.ghost} onClick={() => setOpen(false)}>Cancel</button>
            <SubmitButton pendingLabel="Adding staff…">Add staff member</SubmitButton>
          </div>
        </form>
      </Modal>
    </>
  )
}
