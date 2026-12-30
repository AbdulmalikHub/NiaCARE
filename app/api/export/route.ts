import { NextResponse, type NextRequest } from 'next/server'
import { branchOptions, can, getSessionUser } from '@/lib/auth'
import { buildReport, isReportKey, reportToCsv, type ReportKey } from '@/lib/reports'
import { parsePeriod } from '@/lib/period'

export async function GET(request: NextRequest) {
  const user = await getSessionUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  if (!can(user, 'reports.view')) return NextResponse.json({ error: 'Forbidden' }, { status: 403 })

  const sp = request.nextUrl.searchParams
  const requested = sp.get('report') ?? undefined
  const key: ReportKey = isReportKey(requested) ? requested : 'treatment'
  const period = parsePeriod({ period: sp.get('period') ?? undefined, from: sp.get('from') ?? undefined, to: sp.get('to') ?? undefined })

  const branches = branchOptions(user)
  const branchParam = sp.get('branch') ?? undefined
  const allowedIds = new Set(branches.map((b) => b.id))
  const branchIds = branchParam && allowedIds.has(branchParam) ? [branchParam] : branches.map((b) => b.id)
  const branchLabel = branchParam && allowedIds.has(branchParam) ? branches.find((b) => b.id === branchParam)?.name ?? 'Selected branch' : 'All branches'

  const report = buildReport({ key, practiceId: user.practiceId, branchIds, branchLabel, period, generatedBy: user.fullName })
  const csv = reportToCsv(report)
  const filename = `niacare-${key}-report-${period.start}-to-${period.end}.csv`
  return new NextResponse(csv, {
    status: 200,
    headers: {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': `attachment; filename="${filename}"`,
      'Cache-Control': 'no-store',
    },
  })
}
