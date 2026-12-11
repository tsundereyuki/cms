'use client'

import { format } from 'date-fns'
import { CalendarIcon, XIcon } from 'lucide-react'
import { useState } from 'react'

import { Button } from '@/components/ui/button'
import { Calendar } from '@/components/ui/calendar'
import { Input } from '@/components/ui/input'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { cn } from '@/lib/utils'

function timeOf(date: Date | null): string {
  return date ? format(date, 'HH:mm') : '09:00'
}

function withTime(day: Date, time: string): Date {
  const [h = 0, m = 0] = time.split(':').map(Number)
  const next = new Date(day)
  next.setHours(h, m, 0, 0)
  return next
}

/** Local-time date + time picker that reads and writes ISO strings. */
export function DateTimePicker({
  value,
  onChange,
  placeholder = 'Pick a date and time',
  clearable = true,
  disabled,
  minDate,
  id,
  invalid,
  className,
}: {
  value: string | null
  onChange: (value: string | null) => void
  placeholder?: string
  clearable?: boolean
  disabled?: boolean
  minDate?: Date
  id?: string
  invalid?: boolean
  className?: string
}) {
  const [open, setOpen] = useState(false)
  const date = value ? new Date(value) : null
  const valid = date && !Number.isNaN(date.getTime()) ? date : null

  return (
    <div className={cn('flex items-center gap-1', className)}>
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger
          render={
            <Button
              id={id}
              variant="outline"
              disabled={disabled}
              aria-invalid={invalid || undefined}
              className={cn('min-w-0 flex-1 justify-start font-normal', !valid && 'text-muted-foreground')}
            />
          }
        >
          <CalendarIcon />
          <span className="truncate">{valid ? format(valid, 'PP · HH:mm') : placeholder}</span>
        </PopoverTrigger>
        <PopoverContent className="w-auto p-0" align="start">
          <Calendar
            mode="single"
            selected={valid ?? undefined}
            defaultMonth={valid ?? undefined}
            disabled={minDate ? { before: minDate } : undefined}
            onSelect={(day) => day && onChange(withTime(day, timeOf(valid)).toISOString())}
          />
          <div className="flex items-center gap-2 border-t p-3">
            <span className="text-sm text-muted-foreground">Time</span>
            <Input
              type="time"
              className="ml-auto w-28"
              value={timeOf(valid)}
              onChange={(event) => {
                if (!event.target.value) return
                onChange(withTime(valid ?? new Date(), event.target.value).toISOString())
              }}
            />
          </div>
          <div className="flex justify-between gap-2 border-t p-2">
            <Button
              size="sm"
              variant="ghost"
              onClick={() => {
                onChange(new Date().toISOString())
                setOpen(false)
              }}
            >
              Now
            </Button>
            <Button size="sm" onClick={() => setOpen(false)}>
              Done
            </Button>
          </div>
        </PopoverContent>
      </Popover>
      {clearable && valid && !disabled && (
        <Button variant="ghost" size="icon" onClick={() => onChange(null)}>
          <XIcon />
          <span className="sr-only">Clear date</span>
        </Button>
      )}
    </div>
  )
}
