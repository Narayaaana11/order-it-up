"use client"

import * as React from "react"
import { CalendarDays, ChevronLeft, ChevronRight, X } from "lucide-react"

import { cn } from "@/lib/utils"
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover"

const WEEKDAYS = ["Su", "Mo", "Tu", "We", "Th", "Fr", "Sa"]
const MONTHS = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
]
const SHORT_MONTHS = [
  "Jan", "Feb", "Mar", "Apr", "May", "Jun",
  "Jul", "Aug", "Sep", "Oct", "Nov", "Dec",
]

function parseYmd(value: string | undefined): { y: number; m: number; d: number } | null {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null
  const [y, m, d] = value.split("-").map(Number)
  if (!y || m < 1 || m > 12 || d < 1 || d > 31) return null
  return { y, m, d }
}

function formatYmd(y: number, m: number, d: number): string {
  return `${String(y).padStart(4, "0")}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`
}

function getTodayYmd(): string {
  const now = new Date()
  return formatYmd(now.getFullYear(), now.getMonth() + 1, now.getDate())
}

function formatDisplayDate(value: string | undefined, placeholder: string): string {
  const parsed = parseYmd(value)
  if (!parsed) return placeholder
  return `${SHORT_MONTHS[parsed.m - 1]} ${String(parsed.d).padStart(2, "0")}, ${parsed.y}`
}

export interface DatePickerProps {
  value: string
  onChange: (value: string) => void
  min?: string
  max?: string
  placeholder?: string
  disabled?: boolean
  clearable?: boolean
  className?: string
  "aria-label"?: string
  id?: string
}

export function DatePicker({
  value,
  onChange,
  min,
  max,
  placeholder = "Select date",
  disabled = false,
  clearable = false,
  className,
  "aria-label": ariaLabel,
  id,
}: DatePickerProps) {
  const [open, setOpen] = React.useState(false)
  const parsed = parseYmd(value)
  const today = parseYmd(getTodayYmd())!
  const [viewYear, setViewYear] = React.useState(parsed?.y ?? today.y)
  const [viewMonth, setViewMonth] = React.useState(parsed?.m ?? today.m)

  React.useEffect(() => {
    if (open) {
      const target = parseYmd(value) ?? parseYmd(getTodayYmd())!
      setViewYear(target.y)
      setViewMonth(target.m)
    }
  }, [open, value])

  const firstDayOfWeek = new Date(viewYear, viewMonth - 1, 1).getDay()
  const daysInMonth = new Date(viewYear, viewMonth, 0).getDate()
  const todayStr = getTodayYmd()

  const prevMonth = () => {
    if (viewMonth === 1) {
      setViewYear((y) => y - 1)
      setViewMonth(12)
    } else {
      setViewMonth((m) => m - 1)
    }
  }

  const nextMonth = () => {
    if (viewMonth === 12) {
      setViewYear((y) => y + 1)
      setViewMonth(1)
    } else {
      setViewMonth((m) => m + 1)
    }
  }

  const isDisabledDay = (ymd: string) => {
    if (min && ymd < min) return true
    if (max && ymd > max) return true
    return false
  }

  const cells: Array<number | null> = []
  for (let i = 0; i < firstDayOfWeek; i++) cells.push(null)
  for (let d = 1; d <= daysInMonth; d++) cells.push(d)

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          id={id}
          type="button"
          disabled={disabled}
          aria-label={ariaLabel}
          className={cn(
            "inline-flex h-9 items-center justify-between gap-2 rounded-lg border border-border bg-card px-3 text-sm font-medium text-foreground shadow-xs transition-colors hover:bg-muted/50 focus:outline-none focus:ring-2 focus:ring-brand/30 disabled:cursor-not-allowed disabled:opacity-50",
            !value && "text-muted-foreground",
            className
          )}
        >
          <span className="truncate tabular-nums">{formatDisplayDate(value, placeholder)}</span>
          <span className="flex items-center gap-1 shrink-0">
            {clearable && value && !disabled && (
              <span
                role="button"
                tabIndex={0}
                aria-label="Clear date"
                onClick={(e) => {
                  e.stopPropagation()
                  onChange("")
                }}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault()
                    e.stopPropagation()
                    onChange("")
                  }
                }}
                className="rounded p-0.5 text-muted-foreground hover:bg-muted hover:text-foreground"
              >
                <X className="size-3.5" />
              </span>
            )}
            <CalendarDays className="size-4 text-muted-foreground" />
          </span>
        </button>
      </PopoverTrigger>
      <PopoverContent className="w-72 p-3" align="start">
        <div className="mb-2.5 flex items-center justify-between">
          <button
            type="button"
            onClick={prevMonth}
            aria-label="Previous month"
            className="inline-flex size-8 items-center justify-center rounded-lg border border-border bg-card text-foreground hover:bg-muted"
          >
            <ChevronLeft className="size-4" />
          </button>
          <span className="text-sm font-semibold text-foreground">
            {MONTHS[viewMonth - 1]} {viewYear}
          </span>
          <button
            type="button"
            onClick={nextMonth}
            aria-label="Next month"
            className="inline-flex size-8 items-center justify-center rounded-lg border border-border bg-card text-foreground hover:bg-muted"
          >
            <ChevronRight className="size-4" />
          </button>
        </div>

        <div className="mb-1 grid grid-cols-7 gap-1 text-center">
          {WEEKDAYS.map((wd) => (
            <div key={wd} className="py-1 text-[11px] font-semibold text-muted-foreground">
              {wd}
            </div>
          ))}
        </div>

        <div className="grid grid-cols-7 gap-1">
          {cells.map((day, idx) => {
            if (day === null) return <div key={`empty-${idx}`} />
            const ymd = formatYmd(viewYear, viewMonth, day)
            const isSelected = value === ymd
            const isToday = ymd === todayStr
            const dayDisabled = isDisabledDay(ymd)

            return (
              <button
                key={ymd}
                type="button"
                disabled={dayDisabled}
                onClick={() => {
                  onChange(ymd)
                  setOpen(false)
                }}
                className={cn(
                  "inline-flex size-8 items-center justify-center rounded-lg text-xs font-medium tabular-nums transition-colors",
                  isSelected
                    ? "bg-brand text-white font-bold shadow-xs"
                    : isToday
                    ? "border border-brand/50 bg-brand/10 text-brand font-semibold hover:bg-brand/20"
                    : "text-foreground hover:bg-muted",
                  dayDisabled && "cursor-not-allowed opacity-35 hover:bg-transparent"
                )}
              >
                {day}
              </button>
            )
          })}
        </div>

        <div className="mt-2.5 flex items-center justify-between border-t border-border pt-2">
          <button
            type="button"
            disabled={isDisabledDay(todayStr)}
            onClick={() => {
              onChange(todayStr)
              setOpen(false)
            }}
            className="rounded-md px-2 py-1 text-xs font-semibold text-brand hover:bg-brand/10 disabled:opacity-40"
          >
            Today
          </button>
          {clearable && value && (
            <button
              type="button"
              onClick={() => {
                onChange("")
                setOpen(false)
              }}
              className="rounded-md px-2 py-1 text-xs font-medium text-muted-foreground hover:bg-muted hover:text-foreground"
            >
              Clear
            </button>
          )}
        </div>
      </PopoverContent>
    </Popover>
  )
}

export interface MonthPickerProps {
  value: string
  onChange: (value: string) => void
  max?: string
  placeholder?: string
  disabled?: boolean
  className?: string
  "aria-label"?: string
  id?: string
}

export function MonthPicker({
  value,
  onChange,
  max,
  placeholder = "Select month",
  disabled = false,
  className,
  "aria-label": ariaLabel,
  id,
}: MonthPickerProps) {
  const [open, setOpen] = React.useState(false)
  const parsed = /^\d{4}-\d{2}$/.test(value)
    ? { y: Number(value.slice(0, 4)), m: Number(value.slice(5, 7)) }
    : null
  const currentYear = new Date().getFullYear()
  const [viewYear, setViewYear] = React.useState(parsed?.y ?? currentYear)

  React.useEffect(() => {
    if (open) {
      setViewYear(parsed?.y ?? new Date().getFullYear())
    }
  }, [open, parsed?.y])

  const displayLabel = parsed
    ? `${SHORT_MONTHS[parsed.m - 1]} ${parsed.y}`
    : placeholder

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          id={id}
          type="button"
          disabled={disabled}
          aria-label={ariaLabel}
          className={cn(
            "inline-flex h-9 items-center justify-between gap-2 rounded-lg border border-border bg-card px-3 text-sm font-medium text-foreground shadow-xs transition-colors hover:bg-muted/50 focus:outline-none focus:ring-2 focus:ring-brand/30 disabled:cursor-not-allowed disabled:opacity-50",
            !value && "text-muted-foreground",
            className
          )}
        >
          <span className="truncate tabular-nums">{displayLabel}</span>
          <CalendarDays className="size-4 shrink-0 text-muted-foreground" />
        </button>
      </PopoverTrigger>
      <PopoverContent className="w-64 p-3" align="start">
        <div className="mb-2.5 flex items-center justify-between">
          <button
            type="button"
            onClick={() => setViewYear((y) => y - 1)}
            aria-label="Previous year"
            className="inline-flex size-8 items-center justify-center rounded-lg border border-border bg-card text-foreground hover:bg-muted"
          >
            <ChevronLeft className="size-4" />
          </button>
          <span className="text-sm font-semibold tabular-nums text-foreground">{viewYear}</span>
          <button
            type="button"
            onClick={() => setViewYear((y) => y + 1)}
            aria-label="Next year"
            className="inline-flex size-8 items-center justify-center rounded-lg border border-border bg-card text-foreground hover:bg-muted"
          >
            <ChevronRight className="size-4" />
          </button>
        </div>
        <div className="grid grid-cols-3 gap-1.5">
          {SHORT_MONTHS.map((label, idx) => {
            const ym = `${String(viewYear).padStart(4, "0")}-${String(idx + 1).padStart(2, "0")}`
            const isSelected = value === ym
            const monthDisabled = Boolean(max && ym > max)
            return (
              <button
                key={ym}
                type="button"
                disabled={monthDisabled}
                onClick={() => {
                  onChange(ym)
                  setOpen(false)
                }}
                className={cn(
                  "rounded-lg py-2 text-xs font-semibold transition-colors",
                  isSelected
                    ? "bg-brand text-white shadow-xs"
                    : "text-foreground hover:bg-muted",
                  monthDisabled && "cursor-not-allowed opacity-35 hover:bg-transparent"
                )}
              >
                {label}
              </button>
            )
          })}
        </div>
      </PopoverContent>
    </Popover>
  )
}
