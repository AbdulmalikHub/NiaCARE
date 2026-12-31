import Link from 'next/link'
import { getSessionUser } from '@/lib/auth'
import { roleHome } from '@/lib/constants'

export default async function ForbiddenPage() {
  const user = await getSessionUser()
  return (
    <main className="flex min-h-screen items-center justify-center bg-surface px-6">
      <div className="card max-w-md p-8 text-center">
        <span className="mx-auto flex size-12 items-center justify-center rounded-2xl bg-lime text-lg font-extrabold text-lime-foreground">N</span>
        <h1 className="mt-4 text-xl font-extrabold tracking-tight text-foreground">You do not have access to this area</h1>
        <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
          Your role does not include permission for this page. If you believe you need access, ask your Facility Owner to review your role permissions.
        </p>
        <Link href={user ? roleHome(user.role) : '/login'} className="mt-5 inline-flex rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground hover:bg-primary-deep">
          {user ? 'Back to my dashboard' : 'Go to sign in'}
        </Link>
      </div>
    </main>
  )
}
