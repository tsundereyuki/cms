import { redirect } from 'next/navigation'

/** The CMS has no public website of its own. */
export default function Home() {
  redirect('/admin')
}
