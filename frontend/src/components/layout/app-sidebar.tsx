import { BookOpen, ChevronDown, CirclePlus, Combine, Database, Info, Newspaper, Trophy, Activity, Users } from 'lucide-react'
import { NavLink, useLocation } from 'react-router'
import { Button } from '@/components/ui/button'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible'
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarMenuSub,
  SidebarMenuSubButton,
  SidebarMenuSubItem,
  SidebarSeparator,
} from '@/components/ui/sidebar'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { ClusterStatus } from './cluster-status'

const NAV = [
  { to: '/', label: 'Top articles', icon: Trophy, end: true },
  { to: '/articles', label: 'Articles', icon: Newspaper },
  { to: '/users', label: 'Users', icon: Users },
  { to: '/reads', label: 'Reads & joins', icon: Combine },
]

const ADD = [
  { to: '/add/user', label: 'New user' },
  { to: '/add/article', label: 'New article' },
  { to: '/add/read', label: 'New read' },
]

// Larger, bolder items than the shadcn default, as in the reference design.
const ITEM = 'h-11 gap-3 rounded-md px-3 text-[15px] font-medium text-sidebar-foreground/90 [&_svg]:size-5! [&_svg]:text-muted-foreground data-active:shadow-sm data-active:[&_svg]:text-primary'

export function AppSidebar() {
  const { pathname } = useLocation()
  const adding = pathname.startsWith('/add')

  return (
    <Sidebar className="border-r-0" style={{ '--sidebar-width': '17rem' } as React.CSSProperties}>
      <SidebarHeader className="px-5 pt-6 pb-2">
        <NavLink to="/" className="flex items-center gap-3">
          <span className="flex size-11 items-center justify-center rounded-md bg-primary text-primary-foreground">
            <Database className="size-6" />
          </span>
          <span className="text-[17px] leading-tight font-bold tracking-wide uppercase">
            News data
            <br />
            center
          </span>
        </NavLink>
        <p className="mt-3 flex items-center gap-1.5 text-sm text-muted-foreground">
          Two servers, one news archive
          <Tooltip>
            <TooltipTrigger asChild>
              <Info className="size-4 cursor-help" />
            </TooltipTrigger>
            <TooltipContent side="right" className="max-w-64">
              Users, articles and reads are split between DBMS1 (Beijing, science) and DBMS2 (Hong Kong, science and
              technology), with a Redis cache per server and media in HDFS.
            </TooltipContent>
          </Tooltip>
        </p>
      </SidebarHeader>

      <SidebarSeparator className="mx-5 my-3" />

      <SidebarContent className="px-3">
        <SidebarGroup>
          <SidebarMenu className="gap-1">
            {NAV.map(({ to, label, icon: Icon, end }) => (
              <SidebarMenuItem key={to}>
                <NavLink to={to} end={end}>
                  {({ isActive }) => (
                    <SidebarMenuButton isActive={isActive} className={ITEM} asChild>
                      <span>
                        <Icon />
                        <span>{label}</span>
                      </span>
                    </SidebarMenuButton>
                  )}
                </NavLink>
              </SidebarMenuItem>
            ))}

            <Collapsible defaultOpen={adding} className="group/collapsible">
              <SidebarMenuItem>
                <CollapsibleTrigger asChild>
                  <SidebarMenuButton className={ITEM}>
                    <CirclePlus />
                    <span>Add data</span>
                    <ChevronDown className="ml-auto size-4! transition-transform group-data-[state=open]/collapsible:rotate-180" />
                  </SidebarMenuButton>
                </CollapsibleTrigger>
                <CollapsibleContent>
                  <SidebarMenuSub className="mx-0 ml-4 border-l-0 px-0 py-1">
                    {ADD.map(({ to, label }) => (
                      <SidebarMenuSubItem key={to}>
                        <NavLink to={to}>
                          {({ isActive }) => (
                            <SidebarMenuSubButton
                              isActive={isActive}
                              asChild
                              className="h-10 rounded-md px-3 text-[15px] text-muted-foreground data-active:bg-sidebar-accent data-active:font-medium data-active:text-foreground data-active:shadow-sm"
                            >
                              <span>{label}</span>
                            </SidebarMenuSubButton>
                          )}
                        </NavLink>
                      </SidebarMenuSubItem>
                    ))}
                  </SidebarMenuSub>
                </CollapsibleContent>
              </SidebarMenuItem>
            </Collapsible>

            <SidebarMenuItem>
              <NavLink to="/monitoring">
                {({ isActive }) => (
                  <SidebarMenuButton isActive={isActive} className={ITEM} asChild>
                    <span>
                      <Activity />
                      <span>Monitoring</span>
                    </span>
                  </SidebarMenuButton>
                )}
              </NavLink>
            </SidebarMenuItem>
          </SidebarMenu>
        </SidebarGroup>
      </SidebarContent>

      <SidebarFooter className="gap-3 px-5 pb-6">
        <ClusterStatus />
        <Button variant="outline" className="h-10 justify-between rounded-md bg-card text-[15px]" asChild>
          <a href="/docs" target="_blank" rel="noreferrer">
            API documentation
            <BookOpen className="text-muted-foreground" />
          </a>
        </Button>
      </SidebarFooter>
    </Sidebar>
  )
}
