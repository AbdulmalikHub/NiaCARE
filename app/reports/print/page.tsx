import Image from 'next/image'
import Link from 'next/link'
import { requirePermission, resolveScope, branchOptions } from '@/lib/auth'
import { buildReport, isReportKey, type ReportKey } from '@/lib/reports'
import { one, periodFrom, type SP } from '@/lib/params'
import { PrintButton } from '@/components/print-button'
import { btn } from '@/components/ui'
import { fmtDateTime } from '@/lib/dates'

export default async function ReportPrintPage({ searchParams }: { searchParams: Promise<SP> }) {
  const user = await requirePermission('reports.view')
  const sp = await searchParams
  const period = periodFrom(sp)
  const scope = resolveScope(user, one(sp, 'branch'))
  const branches = branchOptions(user)
  const requested = one(sp, 'report')
  const key: ReportKey = isReportKey(requested) ? requested : 'treatment'
  const branchLabel = scope.branchId ? branches.find((b) => b.id === scope.branchId)?.name ?? 'Selected branch' : 'All branches'
  const report = buildReport({ key, practiceId: user.practiceId, branchIds: scope.branchIds, branchLabel, period, generatedBy: user.fullName })

  return (
    <main className="mx-auto max-w-4xl bg-white px-6 py-8 print:px-0 print:py-0">
      <div className="no-print mb-5 flex items-center justify-between gap-3">
        <Link href={`/reports?report=${key}`} className="text-sm font-semibold text-primary hover:underline">← Back to reports</Link>
        <PrintButton />
      </div>

      <header className="flex items-start justify-between border-b-2 border-primary pb-4">
        <div>
          <p className="text-xs font-bold uppercase tracking-[0.16em] text-primary">{user.practiceName}</p>
          <h1 className="mt-1 text-2xl font-extrabold tracking-tight text-foreground">{report.title}</h1>
          <p className="mt-1 text-sm text-muted-foreground">{report.description}</p>
        </div>
        <Image src="/nia-logo.webp" alt="NIA Quality Care" width={746} height={311} className="h-12 w-auto shrink-0 object-contain" />
      </header>

      <dl className="mt-4 grid grid-cols-2 gap-x-8 gap-y-1.5 text-sm sm:grid-cols-4">
        <div><dt className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Period</dt><dd className="font-semibold">{report.periodLabel}</dd></div>
        <div><dt className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Compared with</dt><dd>{report.previousLabel}</dd></div>
        <div><dt className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Branch</dt><dd>{report.branchLabel}</dd></div>
        <div><dt className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Generated</dt><dd>{fmtDateTime(new Date().toISOString())}</dd></div>
      </dl>

      <section className="mt-6">
        <h2 className="text-base font-bold">Performance measures</h2>
        <table className="mt-2 w-full border-collapse text-sm">
          <thead>
            <tr className="border-b border-border-strong text-left text-xs uppercase tracking-wide text-muted-foreground">
              <th className="py-2 pr-3">Measure</th><th className="py-2 pr-3">{report.periodLabel}</th><th className="py-2 pr-3">{report.previousLabel}</th><th className="py-2 pr-3">Target</th><th className="py-2">Status</th>
            </tr>
          </thead>
          <tbody>
            {report.kpis.map((k) => (
              <tr key={k.label} className="border-b border-border">
                <td className="py-2 pr-3 font-medium">{k.label}</td>
                <td className="py-2 pr-3 font-bold tnum">{k.current}</td>
                <td className="py-2 pr-3 tnum text-muted-foreground">{k.previous}</td>
                <td className="py-2 pr-3 tnum">{k.target}</td>
                <td className="py-2">{k.status}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      {report.trend.length > 1 ? (
        <section className="mt-6">
          <h2 className="text-base font-bold">{report.trendTitle} by period</h2>
          <table className="mt-2 w-full border-collapse text-sm">
            <thead><tr className="border-b border-border-strong text-left text-xs uppercase tracking-wide text-muted-foreground">{report.trend.map((t) => <th key={t.label} className="py-2 pr-3">{t.label}</th>)}</tr></thead>
            <tbody><tr>{report.trend.map((t) => <td key={t.label} className="py-2 pr-3 font-semibold tnum">{t.display}</td>)}</tr></tbody>
          </table>
        </section>
      ) : null}

      {report.breakdown.length > 0 ? (
        <section className="mt-6">
          <h2 className="text-base font-bold">Record breakdown</h2>
          <table className="mt-2 w-full max-w-md border-collapse text-sm">
            <tbody>
              {report.breakdown.map((b) => (
                <tr key={b.label} className="border-b border-border"><td className="py-1.5 pr-3">{b.label}</td><td className="py-1.5 text-right font-semibold tnum">{b.value}</td></tr>
              ))}
            </tbody>
          </table>
        </section>
      ) : null}

      {report.insights.length > 0 ? (
        <section className="mt-6">
          <h2 className="text-base font-bold">Management insights</h2>
          <ul className="mt-2 flex flex-col gap-2.5">
            {report.insights.map((ins, i) => (
              <li key={i} className="border-l-2 border-primary pl-3">
                <p className="text-sm font-semibold">[{ins.severity.toUpperCase()}] {ins.title}</p>
                <p className="text-sm text-muted-foreground">{ins.body}</p>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {report.actions.length > 0 ? (
        <section className="mt-6">
          <h2 className="text-base font-bold">Related management actions</h2>
          <table className="mt-2 w-full border-collapse text-sm">
            <thead><tr className="border-b border-border-strong text-left text-xs uppercase tracking-wide text-muted-foreground"><th className="py-2 pr-3">Action</th><th className="py-2 pr-3">Responsible</th><th className="py-2 pr-3">Due</th><th className="py-2">Status</th></tr></thead>
            <tbody>
              {report.actions.map((a) => (
                <tr key={a.id} className="border-b border-border"><td className="py-2 pr-3">{a.title}</td><td className="py-2 pr-3">{a.responsible}</td><td className="py-2 pr-3 whitespace-nowrap">{a.due || '—'}</td><td className="py-2">{a.status}</td></tr>
              ))}
            </tbody>
          </table>
        </section>
      ) : null}

      <section className="mt-6">
        <h2 className="text-base font-bold">Supporting data ({report.table.rows.length} rows)</h2>
        {report.table.rows.length === 0 ? (
          <p className="mt-2 text-sm text-muted-foreground">No records for the selected filters.</p>
        ) : (
          <table className="mt-2 w-full border-collapse text-[11px]">
            <thead>
              <tr className="border-b border-border-strong text-left uppercase tracking-wide text-muted-foreground">
                {report.table.head.map((h) => <th key={h} className="py-1.5 pr-2">{h}</th>)}
              </tr>
            </thead>
            <tbody>
              {report.table.rows.map((row, i) => (
                <tr key={i} className="border-b border-border">
                  {row.map((cell, j) => <td key={j} className="py-1.5 pr-2">{cell || '—'}</td>)}
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>

      {report.notes.length > 0 ? (
        <section className="mt-6 border-t border-border pt-4">
          <h2 className="text-sm font-bold">How these measures are calculated</h2>
          <ul className="mt-1 list-disc pl-5 text-xs leading-relaxed text-muted-foreground">
            {report.notes.map((n) => <li key={n}>{n}</li>)}
          </ul>
        </section>
      ) : null}

      <footer className="mt-6 flex items-center justify-between border-t border-border pt-3 text-xs text-muted-foreground">
        <span>Generated by {report.generatedBy} · NIA Quality Care</span>
        <span className="no-print"><Link href="/reports" className={btn.ghost}>Reports</Link></span>
      </footer>
    </main>
  )
}
