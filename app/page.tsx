import { redirect } from 'next/navigation'
import { getSessionUser } from '@/lib/auth'
import { roleHome } from '@/lib/constants'

export default async function Home() {
  const user = await getSessionUser()
  if (!user) redirect('/login')
  redirect(roleHome(user.role))
}
