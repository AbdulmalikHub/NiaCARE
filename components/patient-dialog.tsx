'use client'

import { useState } from 'react'
import { Pencil, UserPlus } from 'lucide-react'
import { Modal } from './modal'
import { SubmitButton } from './form'
import { btn } from './ui'
import { createPatient, updatePatientDetails } from '@/app/actions/patients'
import { PATIENT_GENDERS, PATIENT_PAYMENT_TYPES } from '@/lib/constants'

type Branch = { id: string; name: string }
type Variant = 'primary' | 'secondary' | 'ghost'

export type PatientFormValues = {
  id?: string
  first_name?: string | null
  last_name?: string | null
  phone?: string | null
  email?: string | null
  date_of_birth?: string | null
  gender?: string | null
  payment_type?: string | null
}

export function PatientDialog({
  mode,
  branches = [],
  patient = {},
  triggerLabel,
  triggerVariant = 'primary',
  triggerClassName,
  returnTo,
}: {
  mode: 'create' | 'edit'
  branches?: Branch[]
  patient?: PatientFormValues
  triggerLabel: string
  triggerVariant?: Variant
  triggerClassName?: string
  returnTo?: string
}) {
  const [open, setOpen] = useState(false)
  const prefix = mode === 'create' ? 'new-patient' : 'edit-patient'
  const isCreate = mode === 'create'
  const Icon = isCreate ? UserPlus : Pencil

  return (
    <>
      <button
        type="button"
        className={`${btn[triggerVariant]} ${triggerClassName ?? ''}`}
        onClick={() => setOpen(true)}
      >
        <Icon className="size-4" aria-hidden="true" />
        {triggerLabel}
      </button>
      <Modal open={open} onClose={() => setOpen(false)} title={isCreate ? 'Register new patient' : 'Edit patient details'} width="max-w-xl">
        <form action={isCreate ? createPatient : updatePatientDetails} className="flex flex-col gap-4">
          {!isCreate ? <input type="hidden" name="patient_id" value={patient.id} /> : null}
          <input type="hidden" name="returnTo" value={returnTo ?? (isCreate ? '/patients' : `/patients/${patient.id}`)} />
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor={`${prefix}-first`} className="label">First name</label>
              <input id={`${prefix}-first`} name="first_name" required autoComplete="off" defaultValue={patient.first_name ?? ''} className="field" placeholder="Wanjiru" />
            </div>
            <div>
              <label htmlFor={`${prefix}-last`} className="label">Last name</label>
              <input id={`${prefix}-last`} name="last_name" required autoComplete="off" defaultValue={patient.last_name ?? ''} className="field" placeholder="Kariuki" />
            </div>
            <div>
              <label htmlFor={`${prefix}-phone`} className="label">Phone number</label>
              <input id={`${prefix}-phone`} name="phone" required type="tel" defaultValue={patient.phone ?? ''} className="field" placeholder="+254 7XX XXX XXX" />
            </div>
            <div>
              <label htmlFor={`${prefix}-email`} className="label">Email <span className="font-normal normal-case">(optional)</span></label>
              <input id={`${prefix}-email`} name="email" type="email" defaultValue={patient.email ?? ''} className="field" placeholder="name@example.ng" />
            </div>
            <div>
              <label htmlFor={`${prefix}-dob`} className="label">Date of birth <span className="font-normal normal-case">(optional)</span></label>
              <input id={`${prefix}-dob`} name="date_of_birth" type="date" defaultValue={patient.date_of_birth ?? ''} className="field" />
            </div>
            <div>
              <label htmlFor={`${prefix}-gender`} className="label">Gender <span className="font-normal normal-case">(optional)</span></label>
              <select id={`${prefix}-gender`} name="gender" defaultValue={patient.gender ?? ''} className="field">
                <option value="">Not recorded</option>
                {PATIENT_GENDERS.map((g) => <option key={g} value={g}>{g}</option>)}
              </select>
            </div>
            <div className={isCreate ? '' : 'sm:col-span-2'}>
              <label htmlFor={`${prefix}-payment`} className="label">Payment type</label>
              <select id={`${prefix}-payment`} name="payment_type" required defaultValue={patient.payment_type ?? 'Cash'} className="field">
                {PATIENT_PAYMENT_TYPES.map((p) => <option key={p} value={p}>{p}</option>)}
              </select>
            </div>
            {isCreate && branches.length > 0 ? (
              <div className="sm:col-span-2">
                <label htmlFor={`${prefix}-branch`} className="label">Home branch</label>
                <select id={`${prefix}-branch`} name="branch_id" required defaultValue={branches.length === 1 ? branches[0].id : ''} className="field">
                  <option value="" disabled>Select facility</option>
                  {branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
                </select>
              </div>
            ) : null}
          </div>
          <p className="text-xs leading-relaxed text-muted-foreground">
            {isCreate
              ? 'A patient number is assigned automatically. Clinical and financial history stays linked to this record across treatment plans, appointments, follow-ups and tracking cases.'
              : 'Changes apply to the shared patient record used by every module.'}
          </p>
          <div className="flex flex-wrap items-center justify-end gap-2 border-t border-border pt-4">
            <button type="button" className={btn.ghost} onClick={() => setOpen(false)}>Cancel</button>
            <SubmitButton pendingLabel={isCreate ? 'Registering…' : 'Saving…'}>{isCreate ? 'Register patient' : 'Save details'}</SubmitButton>
          </div>
        </form>
      </Modal>
    </>
  )
}
