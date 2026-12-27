import { Home } from 'lucide-react'
import { Fragment, type ReactNode } from 'react'
import { Link } from 'react-router'
import {
  Breadcrumb,
  BreadcrumbItem,
  BreadcrumbLink,
  BreadcrumbList,
  BreadcrumbPage,
  BreadcrumbSeparator,
} from '@/components/ui/breadcrumb'
import { SidebarTrigger } from '@/components/ui/sidebar'

type Crumb = { label: string; to?: string }

/** Breadcrumb, large title and optional actions, as at the top of the reference design. */
export function PageHeader({
  title,
  crumbs = [],
  description,
  actions,
}: {
  title: ReactNode
  crumbs?: Crumb[]
  description?: ReactNode
  actions?: ReactNode
}) {
  return (
    <header className="mb-8">
      <div className="mb-6 flex items-center gap-3">
        <SidebarTrigger className="md:hidden" />
        <Breadcrumb>
          <BreadcrumbList className="text-[15px]">
            <BreadcrumbItem>
              <BreadcrumbLink asChild>
                <Link to="/" className="flex items-center gap-2 text-foreground">
                  <Home className="size-4 text-muted-foreground" />
                  Home
                </Link>
              </BreadcrumbLink>
            </BreadcrumbItem>
            {crumbs.map((crumb, i) => (
              <Fragment key={i}>
                <BreadcrumbSeparator />
                <BreadcrumbItem>
                  {crumb.to ? (
                    <BreadcrumbLink asChild>
                      <Link to={crumb.to} className="text-foreground">
                        {crumb.label}
                      </Link>
                    </BreadcrumbLink>
                  ) : (
                    <BreadcrumbPage className="max-w-md truncate text-muted-foreground">{crumb.label}</BreadcrumbPage>
                  )}
                </BreadcrumbItem>
              </Fragment>
            ))}
          </BreadcrumbList>
        </Breadcrumb>
      </div>
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-4xl font-bold tracking-tight md:text-5xl">{title}</h1>
          {description && <p className="mt-3 max-w-2xl text-base text-muted-foreground">{description}</p>}
        </div>
        {actions && <div className="flex items-center gap-2">{actions}</div>}
      </div>
    </header>
  )
}

/** A white rounded block of the main column. */
export function Panel({ id, title, icon, actions, children, className = '' }: {
  id?: string
  title?: ReactNode
  icon?: ReactNode
  actions?: ReactNode
  children: ReactNode
  className?: string
}) {
  return (
    <section id={id} className={`scroll-mt-6 rounded-lg border bg-card p-6 ${className}`}>
      {(title || actions) && (
        <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
          {title && (
            <h2 className="flex items-center gap-3 text-2xl font-bold tracking-tight">
              {icon && <span className="text-primary [&_svg]:size-6">{icon}</span>}
              {title}
            </h2>
          )}
          {actions}
        </div>
      )}
      {children}
    </section>
  )
}
