'use client'

import { addHours, startOfHour } from 'date-fns'
import { useState, useTransition } from 'react'
import { toast } from 'sonner'

import { scheduleDocumentAction } from '@/admin/actions/documents'
import type { DocumentCollection } from '@/admin/schemas'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Field, FieldDescription, FieldLabel } from '@/components/ui/field'
import { Spinner } from '@/components/ui/spinner'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'

import { DateTimePicker } from '../date-time-picker'

export type ScheduleType = 'publish' | 'unpublish'

interface ScheduleDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  collection: DocumentCollection
  id: number
  defaultType?: ScheduleType
  /** Save pending edits first, so the scheduled publish ships what the editor shows. Return false to abort. */
  beforeSchedule?: () => Promise<boolean>
  onScheduled: () => void
}

export function ScheduleDialog({ open, onOpenChange, ...props }: ScheduleDialogProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        {/* The popup unmounts when closed, so each opening starts from fresh state. */}
        <ScheduleForm onOpenChange={onOpenChange} {...props} />
      </DialogContent>
    </Dialog>
  )
}

function ScheduleForm({
  onOpenChange,
  collection,
  id,
  defaultType = 'publish',
  beforeSchedule,
  onScheduled,
}: Omit<ScheduleDialogProps, 'open'>) {
  const [type, setType] = useState<ScheduleType>(defaultType)
  const [at, setAt] = useState<string | null>(() => addHours(startOfHour(new Date()), 1).toISOString())
  const [error, setError] = useState<string | null>(null)
  const [pending, startTransition] = useTransition()

  const submit = () => {
    if (!at) return setError('Choose a date and time.')
    if (new Date(at).getTime() < Date.now() + 30_000) return setError('Choose a time in the future.')
    startTransition(async () => {
      if (beforeSchedule && !(await beforeSchedule())) return
      const result = await scheduleDocumentAction(collection, id, type, at)
      if (!result.ok) {
        setError(result.error)
        return
      }
      toast.success(type === 'publish' ? 'Publish scheduled' : 'Unpublish scheduled')
      onOpenChange(false)
      onScheduled()
    })
  }

  return (
    <>
      <DialogHeader>
        <DialogTitle>Schedule</DialogTitle>
        <DialogDescription>
          Publish the latest saved version, or take the page offline, at a set time. Times are in your local time zone.
        </DialogDescription>
      </DialogHeader>
      <div className="flex flex-col gap-4">
        <ToggleGroup
          variant="outline"
          value={[type]}
          onValueChange={(value) => value[0] && setType(value[0] as ScheduleType)}
          className="w-full"
        >
          <ToggleGroupItem value="publish" className="flex-1">
            Publish
          </ToggleGroupItem>
          <ToggleGroupItem value="unpublish" className="flex-1">
            Unpublish
          </ToggleGroupItem>
        </ToggleGroup>
        <Field data-invalid={Boolean(error) || undefined}>
          <FieldLabel>When</FieldLabel>
          <DateTimePicker
            value={at}
            onChange={(value) => {
              setAt(value)
              setError(null)
            }}
            clearable={false}
            minDate={new Date(new Date().setHours(0, 0, 0, 0))}
            invalid={Boolean(error)}
          />
          <FieldDescription className={error ? 'text-destructive' : undefined}>
            {error ?? (type === 'publish' ? 'Unsaved edits are saved as a draft first.' : 'The document becomes a draft.')}
          </FieldDescription>
        </Field>
      </div>
      <DialogFooter>
        <Button variant="outline" onClick={() => onOpenChange(false)}>
          Cancel
        </Button>
        <Button onClick={submit} disabled={pending}>
          {pending && <Spinner />}
          Schedule
        </Button>
      </DialogFooter>
    </>
  )
}
