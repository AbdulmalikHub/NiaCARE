import Link from 'next/link'
import { getScope, requirePermission } from '@/lib/auth'
import { facilityName } from '@/lib/facilities'
import { buildReport, isReportKey, REPORTS, type ReportKey } from '@/lib/reports'
import { addQuery, one, periodFrom, type SP } from '@/lib/params'
import { TrendChart } from '@/components/charts'
import { Badge, Card, PageHeader, SectionTitle, TableShell, btn, statusBadgeTone } from '@/components/ui'

export default async function ReportsPage({ searchParams }: { searchParams: Promise<SP> }) {
  const user = await requirePermission('reports.view')
  const sp = await searchParams
  const period = periodFrom(sp)
  const scope = await getScope(user)
  const requested = one(sp, 'report')
  const key: ReportKey = isReportKey(requested) ? requested : 'treatment'
  const branchLabel = scope.branchId ? facilityName(user.practiceId, scope.branchId) ?? 'Selected facility' : 'All facilities'
  const report = buildReport({ key, practiceId: user.practiceId, branchIds: scope.branchIds, branchLabel, period, generatedBy: user.fullName })

  const exportQuery = new URLSearchParams({ report: key, ...(period.custom ? { from: period.start, to: period.end } : { period: period.type }) })

  const groups = Array.from(new Set(REPORTS.map((r) => r.group)))

  return (
    <div>
      <PageHeader
        eyebrow="Reporting centre"
        title="Reports & Exports"
        description="Operational and intelligence reports with period comparisons and filters. Export the current view to CSV, or open the print view to save it as PDF."
        actions={
          <>
            <a href={`/api/export?${exportQuery.toString()}`} className={btn.secondary}>Export CSV</a>
            <Link href={`/reports/print?${exportQuery.toString()}`} target="_blank" className={btn.primary}>Print / PDF view</Link>
          </>
        }
      />

      <p className="mb-6 flex flex-wrap items-center gap-2 text-xs font-medium text-muted-foreground">
        <span className="rounded-full bg-surface px-2.5 py-1 text-foreground">{period.label}</span>
        <span className="rounded-full bg-surface px-2.5 py-1 text-foreground">{branchLabel}</span>
        <span>The period and facility are set once on the Facility Owner&apos;s dashboard.</span>
      </p>

      <div className="grid gap-5 lg:grid-cols-[220px_1fr]">
        <nav aria-label="Report types" className="flex h-max flex-col gap-4">
          {groups.map((group) => (
            <div key={group}>
              <p className="mb-1.5 px-2 text-[10px] font-bold uppercase tracking-[0.14em] text-muted-foreground">{group}</p>
              <ul className="flex flex-col gap-0.5">
                {REPORTS.filter((r) => r.group === group).map((r) => (
                  <li key={r.key}>
                    <Link href={addQuery('/reports', sp, { report: r.key })} className={`block rounded-lg px-2.5 py-1.5 text-sm font-medium transition ${r.key === key ? 'bg-primary font-semibold text-primary-foreground' : 'text-foreground hover:bg-card'}`}>
                      {r.label}
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </nav>

        <div className="min-w-0">
          <Card className="p-5">
            <SectionTitle
              title={report.title}
              description={report.description}
              action={<Badge tone="neutral">{report.branchLabel}</Badge>}
            />
            <p className="mt-2 text-xs text-muted-foreground">Period {report.periodLabel} · compared with {report.previousLabel} · generated {report.generatedAt} by {report.generatedBy}</p>

            <TableShell className="mt-4 border-0">
              <table className="tbl">
                <thead>
                  <tr><th>Measure</th><th>{report.periodLabel}</th><th>{report.previousLabel}</th><th>Target</th><th>Status</th></tr>
                </thead>
                <tbody>
                  {report.kpis.map((k) => (
                    <tr key={k.label}>
                      <td className="font-medium">{k.label}</td>
                      <td className="font-bold tnum">{k.current}</td>
                      <td className="tnum text-muted-foreground">{k.previous}</td>
                      <td className="tnum">{k.target}</td>
                      <td>{k.status === '—' ? <span className="text-muted-foreground">—</span> : <Badge tone={statusBadgeTone(k.status) === 'neutral' ? 'neutral' : k.status === 'On target' ? 'good' : k.status === 'Needs attention' ? 'warning' : 'critical'}>{k.status}</Badge>}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </TableShell>

            {report.trend.length > 1 ? (
              <div className="mt-5">
                <p className="text-sm font-bold">{report.trendTitle} trend</p>
                <div className="mt-2">
                  <TrendChart data={report.trend.map((t) => ({ label: t.label, value: t.value }))} target={report.trendTarget} unit={report.trendUnit} gradientId={`report-${key}`} />
                </div>
              </div>
            ) : null}
          </Card>

          {report.insights.length > 0 ? (
            <Card className="mt-4 p-5">
              <SectionTitle title="Management insights" description="Signals generated from the records in this report." />
              <ul className="mt-3 flex flex-col divide-y divide-border">
                {report.insights.map((ins, i) => (
                  <li key={i} className="py-2.5 first:pt-0 last:pb-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge tone={ins.severity === 'critical' ? 'critical' : ins.severity === 'warning' ? 'warning' : 'info'}>{ins.severity === 'critical' ? 'Critical' : ins.severity === 'warning' ? 'Needs attention' : 'Information'}</Badge>
                      <p className="text-sm font-semibold text-foreground">{ins.title}</p>
                    </div>
                    <p className="mt-1 text-sm text-muted-foreground">{ins.body}</p>
                  </li>
                ))}
              </ul>
            </Card>
          ) : null}

          {report.actions.length > 0 ? (
            <Card className="mt-4 p-5">
              <SectionTitle title="Related management actions" description="Actions linked to this report, newest first." />
              <TableShell className="mt-3 border-0">
                <table className="tbl">
                  <thead><tr><th>Action</th><th>Responsible</th><th>Due</th><th>Status</th></tr></thead>
                  <tbody>
                    {report.actions.slice(0, 8).map((a) => (
                      <tr key={a.id}>
                        <td><Link href={`/actions/${a.id}`} className="font-semibold text-foreground hover:text-primary">{a.title}</Link></td>
                        <td className="text-xs">{a.responsible}</td>
                        <td className="whitespace-nowrap text-xs">{a.due || '—'}</td>
                        <td><Badge tone={statusBadgeTone(a.status)}>{a.status}</Badge></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </TableShell>
            </Card>
          ) : null}

          <Card className="mt-4 p-5">
            <SectionTitle title="Supporting data" description={`${report.table.rows.length} row${report.table.rows.length === 1 ? '' : 's'}. Showing the first 25 in the browser — the CSV export and print view contain every row.`} />
            {report.table.rows.length === 0 ? (
              <p className="mt-3 text-sm text-muted-foreground">No records in this report for the selected filters.</p>
            ) : (
              <TableShell className="mt-3 border-0">
                <table className="tbl min-w-[720px]">
                  <thead><tr>{report.table.head.map((h) => <th key={h}>{h}</th>)}</tr></thead>
                  <tbody>
                    {report.table.rows.slice(0, 25).map((row, i) => (
                      <tr key={i}>{row.map((cell, j) => <td key={j} className={j === 0 ? 'font-mono text-xs font-semibold' : 'text-xs'}>{cell || '—'}</td>)}</tr>
                    ))}
                  </tbody>
                </table>
              </TableShell>
            )}
          </Card>

          {report.notes.length > 0 ? (
            <Card className="mt-4 p-5">
              <SectionTitle title="How these measures are calculated" />
              <ul className="mt-3 flex list-disc flex-col gap-1.5 pl-5 text-sm text-muted-foreground">
                {report.notes.map((n) => <li key={n}>{n}</li>)}
              </ul>
            </Card>
          ) : null}
        </div>
      </div>
    </div>
  )
}
