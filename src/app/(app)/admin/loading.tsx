import { PageContainer } from '@/components/admin/page-header'
import { Skeleton } from '@/components/ui/skeleton'

export default function AdminLoading() {
  return (
    <PageContainer aria-busy="true" aria-label="Loading">
      <div className="grid gap-2">
        <Skeleton className="h-7 w-48" />
        <Skeleton className="h-4 w-72" />
      </div>
      <Skeleton className="h-9 w-full max-w-md" />
      <div className="grid gap-2">
        {Array.from({ length: 8 }, (_, i) => (
          <Skeleton key={i} className="h-12 w-full" />
        ))}
      </div>
    </PageContainer>
  )
}
