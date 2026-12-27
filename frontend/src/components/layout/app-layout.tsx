import { useEffect } from 'react'
import { Outlet, useLocation, useNavigation } from 'react-router'
import { SidebarInset, SidebarProvider } from '@/components/ui/sidebar'
import { clearQueryDetails } from '@/lib/query-details'
import { AppSidebar } from './app-sidebar'
import { RightRail } from './right-rail'

/** Three columns: navigation, page, and the Query details column. */
export function AppLayout() {
  const { pathname, hash } = useLocation()
  useEffect(() => {
    clearQueryDetails() // details belong to the page that made the request
    if (!hash) window.scrollTo({ top: 0 })
  }, [pathname]) // eslint-disable-line react-hooks/exhaustive-deps -- only on a new page

  // While the next page's code loads, the current page stays and a bar runs at the top.
  const loading = useNavigation().state === 'loading'

  return (
    <SidebarProvider>
      {loading && <div className="fixed inset-x-0 top-0 z-50 h-0.5 animate-pulse bg-primary" role="progressbar" aria-label="Loading the page" />}
      <AppSidebar />
      <SidebarInset className="flex-row">
        <div className="min-w-0 flex-1 px-6 py-8 md:px-10">
          <Outlet />
        </div>
        <RightRail />
      </SidebarInset>
    </SidebarProvider>
  )
}
