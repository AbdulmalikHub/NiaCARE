import type { Metadata, Viewport } from 'next'
import { Plus_Jakarta_Sans, IBM_Plex_Mono } from 'next/font/google'
import './globals.css'

const jakarta = Plus_Jakarta_Sans({
  subsets: ['latin'],
  variable: '--font-jakarta',
  weight: ['400', '500', '600', '700', '800'],
})

const plexMono = IBM_Plex_Mono({
  subsets: ['latin'],
  variable: '--font-plex-mono',
  weight: ['400', '500', '600'],
})

export const metadata: Metadata = {
  title: { absolute: 'Dental Facility Management System' },
  applicationName: 'Dental Facility Management System',
  description:
    'Dental Facility Management System — treatment, follow-ups, appointments, recalls, safety and audits for dental practices.',
}

export const viewport: Viewport = {
  themeColor: '#3f006e',
  width: 'device-width',
  initialScale: 1,
}

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en" className={`${jakarta.variable} ${plexMono.variable} bg-surface`}>
      <body className="font-sans antialiased">{children}</body>
    </html>
  )
}
