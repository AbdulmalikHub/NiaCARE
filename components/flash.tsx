import { one, type SP } from '@/lib/params'

export function Flash({ sp }: { sp: SP }) {
  const error = one(sp, 'error')
  const done = one(sp, 'done')
  if (error) {
    return (
      <div role="alert" className="mb-5 rounded-xl border border-danger/20 bg-danger-bg px-4 py-3 text-sm font-medium text-danger">
        {error}
      </div>
    )
  }
  if (done) {
    return (
      <div role="status" className="mb-5 rounded-xl border border-success/20 bg-success-bg px-4 py-3 text-sm font-medium text-success">
        {done}
      </div>
    )
  }
  return null
}
