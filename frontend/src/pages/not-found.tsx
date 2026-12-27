import { PageHeader } from '@/components/layout/page-header'

export function NotFoundPage() {
  return <PageHeader title="Page not found" crumbs={[{ label: 'Not found' }]} description="This address does not exist." />
}
