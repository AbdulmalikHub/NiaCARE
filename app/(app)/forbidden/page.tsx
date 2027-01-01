import Image from 'next/image'
import Link from 'next/link'
import { requireUser } from '@/lib/auth'
import { roleHome } from '@/lib/constants'

export default async function ForbiddenPage() {
  const user = await requireUser()
  return (
    <div className="mx-auto max-w-md pt-6">
      <div className="card p-8 text-center">
        <Image src="/nia-mark.webp" alt="" width={64} height={64} className="mx-auto size-16 object-contain" />
        <h1 className="mt-4 text-xl font-extrabold tracking-tight text-foreground">You do not have access to this area</h1>
        <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
          Your role does not include permission for this page. If you believe you need access, ask your Facility Owner to review your role permissions.
        </p>
        <Link href={roleHome(user.role)} className="mt-5 inline-flex rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground hover:bg-primary-deep">
          Back to my dashboard
        </Link>
      </div>
    </div>
  )
}
