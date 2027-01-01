import { redirect } from 'next/navigation'

/** Facility management now lives under the Facility Owner's dashboard. */
export default function PracticePage() {
  redirect('/owner/facilities')
}
