import { cookies } from 'next/headers'
import type React from 'react'

import { requireAdminPage } from '@/admin/context'
import { AppSidebar } from '@/components/admin/app-sidebar'
import { Topbar } from '@/components/admin/topbar'
import { SidebarInset, SidebarProvider } from '@/components/ui/sidebar'

export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  // Server-side gate for every admin page (the proxy redirects earlier, this is authoritative).
  const { user } = await requireAdminPage()
  const sidebarOpen = (await cookies()).get('sidebar_state')?.value !== 'false'

  return (
    <SidebarProvider defaultOpen={sidebarOpen}>
      <AppSidebar user={{ name: user.name || 'Admin', email: user.email || '' }} />
      <SidebarInset className="min-w-0">
        <Topbar />
        <div className="flex flex-1 flex-col">{children}</div>
      </SidebarInset>
    </SidebarProvider>
  )
}
