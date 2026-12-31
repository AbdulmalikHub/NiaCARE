export default function AppLoading() {
  return (
    <div role="status" aria-live="polite" className="route-fallback">
      <span className="sr-only">Loading section</span>
      <div aria-hidden="true">
        <div className="mb-6 flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
          <div className="flex flex-col gap-3">
            <div className="h-3 w-24 rounded-full bg-border" />
            <div className="h-7 w-64 max-w-full rounded-lg bg-border" />
            <div className="h-4 w-96 max-w-full rounded-md bg-border/70" />
          </div>
          <div className="h-9 w-36 rounded-lg bg-border/70" />
        </div>
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          {Array.from({ length: 4 }).map((_, i) => (
            <div key={i} className="flex flex-col gap-3 rounded-xl border border-border bg-card p-4">
              <div className="h-3 w-20 rounded-full bg-border" />
              <div className="h-8 w-24 rounded-lg bg-border" />
              <div className="h-3 w-32 rounded-full bg-border/70" />
            </div>
          ))}
        </div>
        <div className="mt-4 flex flex-col gap-3 rounded-xl border border-border bg-card p-5">
          {Array.from({ length: 6 }).map((_, i) => (
            <div key={i} className="flex items-center gap-4">
              <div className="h-4 flex-1 rounded-md bg-border/70" />
              <div className="hidden h-4 w-28 rounded-md bg-border/70 sm:block" />
              <div className="h-5 w-20 rounded-full bg-border" />
            </div>
          ))}
        </div>
      </div>
    </div>
  )
}
