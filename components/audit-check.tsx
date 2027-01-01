'use client'

import { saveAuditCheck } from '@/app/actions/management'
import { SubmitButton } from '@/components/form'

const OPTIONS = [
  { value: 'followed', label: 'Followed', tone: 'border-success bg-success text-white' },
  { value: 'not_followed', label: 'Not followed', tone: 'border-danger bg-danger text-white' },
  { value: 'na', label: 'N/A', tone: 'border-foreground bg-foreground text-white' },
]

export function AuditCheckForm({
  checkId, code, criterionLabel, result, finding, risk, returnTo, editable,
}: {
  checkId: string
  code: string
  criterionLabel: string
  result: string | null
  finding: string | null
  risk: string | null
  returnTo: string
  editable: boolean
}) {
  if (!editable) {
    const tone = result === 'followed' ? 'bg-success-bg text-success' : result === 'not_followed' ? 'bg-danger-bg text-danger' : result === 'na' ? 'bg-surface text-muted-foreground' : 'bg-surface text-muted-foreground'
    return (
      <div className="flex flex-wrap items-start justify-between gap-2 rounded-lg border border-border px-3 py-2">
        <p className="text-xs text-foreground"><span className="font-mono font-bold text-muted-foreground">{code}</span> {criterionLabel}</p>
        <div className="text-right">
          <span className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${tone}`}>{result === 'followed' ? 'Followed' : result === 'not_followed' ? 'Not followed' : result === 'na' ? 'N/A' : 'Not assessed'}</span>
          {finding ? <p className="mt-1 max-w-sm text-xs text-muted-foreground">{finding}</p> : null}
        </div>
      </div>
    )
  }

  return (
    <form action={saveAuditCheck} className="rounded-lg border border-border bg-card px-3 py-2.5">
      <input type="hidden" name="check_id" value={checkId} />
      <input type="hidden" name="returnTo" value={returnTo} />
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs text-foreground"><span className="font-mono font-bold text-muted-foreground">{code}</span> {criterionLabel}</p>
        <div className="flex items-center gap-1.5" role="radiogroup" aria-label={`${code} assessment`}>
          {OPTIONS.map((o) => {
            const checked = result === o.value
            return (
              <label key={o.value} className={`inline-flex cursor-pointer items-center rounded-md border px-2 py-0.5 text-[11px] font-semibold transition ${checked ? o.tone : 'border-border-strong text-muted-foreground hover:border-foreground'}`}>
                <input
                  type="radio"
                  name="result"
                  value={o.value}
                  defaultChecked={checked}
                  className="sr-only"
                  onChange={(event) => event.currentTarget.form?.requestSubmit()}
                />
                {o.label}
              </label>
            )
          })}
        </div>
      </div>
      <div className="mt-2 grid gap-2 sm:grid-cols-[1fr_130px_auto]">
        <input name="finding" defaultValue={finding ?? ''} placeholder="Finding (required when not followed)" className="field !py-1.5 !text-xs" aria-label={`${code} finding`} />
        <select name="risk_level" defaultValue={risk ?? 'Medium'} className="field !py-1.5 !text-xs" aria-label={`${code} risk level`}>
          <option value="Low">Low risk</option>
          <option value="Medium">Medium risk</option>
          <option value="High">High risk</option>
        </select>
        <SubmitButton variant="secondary" className="!px-2.5 !py-1 !text-xs" pendingLabel="Saving…">Save</SubmitButton>
      </div>
    </form>
  )
}
