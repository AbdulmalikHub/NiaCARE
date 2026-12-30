'use client'

import { useState } from 'react'
import { recordFollowUp } from '@/app/actions/ops'
import { SubmitButton } from '@/components/form'
import { FOLLOWUP_OUTCOMES } from '@/lib/constants'

export function FollowUpForm({ followUpId, returnTo, responsibleOptions }: { followUpId: string; returnTo: string; responsibleOptions: { id: string; name: string }[] }) {
  const [outcome, setOutcome] = useState('Appointment booked')
  const needsDate = ['No response', 'Considering', 'Deferred', 'Other'].includes(outcome)
  return (
    <form action={recordFollowUp} className="grid gap-3 sm:grid-cols-2">
      <input type="hidden" name="follow_up_id" value={followUpId} />
      <input type="hidden" name="returnTo" value={returnTo} />
      <div>
        <label className="label" htmlFor={`contact-${followUpId}`}>Contact</label>
        <select id={`contact-${followUpId}`} name="contact_status" className="field" defaultValue="Successful">
          <option value="Successful">Successful — spoke with patient</option>
          <option value="Attempted">Attempted — no answer</option>
        </select>
      </div>
      <div>
        <label className="label" htmlFor={`outcome-${followUpId}`}>Outcome</label>
        <select id={`outcome-${followUpId}`} name="outcome" className="field" value={outcome} onChange={(e) => setOutcome(e.target.value)}>
          {FOLLOWUP_OUTCOMES.map((o) => <option key={o} value={o}>{o}</option>)}
        </select>
      </div>
      {needsDate ? (
        <>
          <div>
            <label className="label" htmlFor={`next-${followUpId}`}>Next follow-up date</label>
            <input id={`next-${followUpId}`} type="date" name="next_date" required className="field" />
            <p className="mt-1 text-xs text-muted-foreground">Required for this outcome so the patient is not lost.</p>
          </div>
          <div>
            <label className="label" htmlFor={`resp-${followUpId}`}>Next responsible person</label>
            <select id={`resp-${followUpId}`} name="next_responsible" className="field" defaultValue="">
              <option value="">Keep current assignee</option>
              {responsibleOptions.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
            </select>
          </div>
        </>
      ) : null}
      <div className="sm:col-span-2">
        <label className="label" htmlFor={`note-${followUpId}`}>Note</label>
        <textarea id={`note-${followUpId}`} name="note" rows={2} className="field" placeholder="What was discussed and agreed with the patient." />
      </div>
      <div className="sm:col-span-2">
        <SubmitButton pendingLabel="Recording…">Record follow-up</SubmitButton>
      </div>
    </form>
  )
}
