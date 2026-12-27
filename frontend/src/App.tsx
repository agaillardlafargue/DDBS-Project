import { createBrowserRouter, RouterProvider } from 'react-router'
import { AppLayout } from '@/components/layout/app-layout'
import { Skeleton } from '@/components/ui/skeleton'

// Each page is loaded the first time it is opened, so the first visit only downloads
// the layout and one page. The monitoring page brings the chart library with it.
const page = (load: () => Promise<{ default: React.ComponentType }>) => async () => ({ Component: (await load()).default })

const router = createBrowserRouter([
  {
    element: <AppLayout />,
    // Shown on the first load, while the opened page's code arrives.
    hydrateFallbackElement: <Skeleton className="m-10 h-96 rounded-lg" />,
    children: [
      { index: true, lazy: page(() => import('@/pages/top-articles').then((m) => ({ default: m.TopArticlesPage }))) },
      { path: 'articles', lazy: page(() => import('@/pages/articles').then((m) => ({ default: m.ArticlesPage }))) },
      { path: 'articles/:aid', lazy: page(() => import('@/pages/article').then((m) => ({ default: m.ArticlePage }))) },
      { path: 'users', lazy: page(() => import('@/pages/users').then((m) => ({ default: m.UsersPage }))) },
      { path: 'reads', lazy: page(() => import('@/pages/reads').then((m) => ({ default: m.ReadsPage }))) },
      { path: 'add/:kind', lazy: page(() => import('@/pages/add').then((m) => ({ default: m.AddPage }))) },
      { path: 'monitoring', lazy: page(() => import('@/pages/monitoring').then((m) => ({ default: m.MonitoringPage }))) },
      { path: '*', lazy: page(() => import('@/pages/not-found').then((m) => ({ default: m.NotFoundPage }))) },
    ],
  },
])

export default function App() {
  return <RouterProvider router={router} />
}
