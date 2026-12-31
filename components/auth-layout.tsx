import Image from 'next/image'
import type { ReactNode } from 'react'

const signals = [
  { title: 'Five intelligence cards', text: 'Treatment performance, follow-up & appointments, recall, patient experience, and safety & IPC — computed from live records.' },
  { title: 'Workflows that chase themselves', text: 'Follow-ups, reminders and escalation rules route each task and alert to the role responsible for it.' },
  { title: 'Quarterly practice audits', text: 'Sample real records against configurable criteria, record findings and raise corrective actions.' },
  { title: 'Management action centre', text: 'Assign an owner, track progress, verify improvement and escalate persistent problems.' },
]

export function AuthLayout({ children }: { children: ReactNode }) {
  return (
    <main className="min-h-screen bg-surface lg:grid lg:grid-cols-[1.02fr_1fr]">
      <section className="relative hidden flex-col justify-between overflow-hidden bg-primary p-12 text-white lg:flex">
        <div className="flex items-center gap-3.5">
          <span className="flex size-14 shrink-0 items-center justify-center rounded-2xl bg-white p-2.5">
            <Image src="/nia-mark.webp" alt="" width={56} height={56} priority className="size-full object-contain" />
          </span>
          <div>
            <p className="text-xl font-extrabold leading-tight tracking-tight">NiaCare</p>
            <p className="text-xs font-medium text-white/60">Dental Practice Operations &amp; Intelligence</p>
          </div>
        </div>
        <div className="max-w-lg">
          <p className="mb-3 text-xs font-bold uppercase tracking-[0.18em] text-lime">See · understand · act</p>
          <h1 className="text-[2.5rem] font-extrabold leading-[1.08] tracking-tight text-balance">Turn practice records into decisions you can act on.</h1>
          <ul className="mt-9 flex flex-col gap-4">
            {signals.map((signal) => (
              <li key={signal.title} className="flex gap-3.5">
                <span className="mt-1.5 h-3.5 w-1 shrink-0 rounded-full bg-lime" />
                <div>
                  <p className="text-sm font-bold">{signal.title}</p>
                  <p className="mt-0.5 text-sm leading-relaxed text-white/65">{signal.text}</p>
                </div>
              </li>
            ))}
          </ul>
        </div>
        <p className="text-xs text-white/45">Demo environment · sample practice data only, no real patient information.</p>
      </section>
      <section className="flex min-h-screen items-center justify-center px-5 py-10 md:px-10">
        <div className="w-full max-w-md">
          <h1 className="sr-only lg:hidden">NiaCare — dental practice operations &amp; intelligence</h1>
          <div className="mb-6 flex justify-center lg:mb-7 lg:justify-start">
            <Image
              src="/nia-logo.webp"
              alt="NIA Quality Care"
              width={112}
              height={112}
              priority
              className="size-24 object-contain lg:size-28"
            />
          </div>
          {children}
        </div>
      </section>
    </main>
  )
}
