'use client'

import { CircleAlertIcon, RotateCcwIcon } from 'lucide-react'
import Link from 'next/link'
import { useEffect } from 'react'

import { PageContainer } from '@/components/admin/page-header'
import { Button } from '@/components/ui/button'
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from '@/components/ui/empty'

export default function AdminError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => {
    console.error(error)
  }, [error])

  return (
    <PageContainer className="justify-center">
      <Empty>
        <EmptyHeader>
          <EmptyMedia variant="icon">
            <CircleAlertIcon />
          </EmptyMedia>
          <EmptyTitle>Something went wrong</EmptyTitle>
          <EmptyDescription>
            The page could not be loaded. Try again, and check the server logs if it keeps happening.
            {error.digest && <span className="mt-2 block font-mono text-xs">Reference: {error.digest}</span>}
          </EmptyDescription>
        </EmptyHeader>
        <EmptyContent className="flex-row justify-center">
          <Button onClick={reset}>
            <RotateCcwIcon /> Try again
          </Button>
          <Button variant="outline" render={<Link href="/admin" />}>
            Dashboard
          </Button>
        </EmptyContent>
      </Empty>
    </PageContainer>
  )
}
