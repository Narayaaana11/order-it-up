"use client"

import * as React from "react"
import { Clock } from "lucide-react"

import { cn } from "@/lib/utils"
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover"

function parseHm(value: string | undefined): { h: number; m: number } | null {
  if (!value || !/^\d{2}:\d{2}$/.test(value)) return null
  const [h, m] = value.split(":").map(Number)
  if (h < 0 || h > 23 || m < 0 || m > 59) return null
  return { h, m }
}

function formatHm(h: number, m: number): string {
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`
}

function formatDisplayTime(value: string | undefined, placeholder: string): string {
  const parsed = parseHm(value)
  if (!parsed) return placeholder
  const period = parsed.h >= 12 ? "PM" : "AM"
  const h12 = parsed.h % 12 === 0 ? 12 : parsed.h % 12
  return `${String(h12).padStart(2, "0")}:${String(parsed.m).padStart(2, "0")} ${period}`
}

const HOURS = Array.from({ length: 24 }, (_, i) => i)
const MINUTES = [0, 5, 10, 15, 20, 25, 30, 35, 40, 45, 50, 55]

export interface TimePickerProps {
  value: string
  onChange: (value: string) => void
  placeholder?: string
  disabled?: boolean
  className?: string
  "aria-label"?: string
  id?: string
}

export function TimePicker({
  value,
  onChange,
  placeholder = "Select time",
  disabled = false,
  className,
  "aria-label": ariaLabel,
  id,
}: TimePickerProps) {
  const [open, setOpen] = React.useState(false)
  const parsed = parseHm(value)
  const selectedHour = parsed?.h ?? 12
  const selectedMinute = parsed?.m ?? 0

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
          <span className="truncate tabular-nums">{formatDisplayTime(value, placeholder)}</span>
          <Clock className="size-4 shrink-0 text-muted-foreground" />
        </button>
      </PopoverTrigger>
      <PopoverContent className="w-60 p-3" align="start">
        <div className="mb-2 flex items-center justify-between text-xs font-semibold text-muted-foreground">
          <span>Hour</span>
          <span>Minute</span>
        </div>
        <div className="grid grid-cols-2 gap-2">
          <div className="max-h-48 overflow-y-auto rounded-lg border border-border p-1">
            {HOURS.map((h) => {
              const isSelected = parsed?.h === h
              const label = `${String(h).padStart(2, "0")} (${h % 12 === 0 ? 12 : h % 12}${h >= 12 ? "p" : "a"})`
              return (
                <button
                  key={h}
                  type="button"
                  onClick={() => onChange(formatHm(h, selectedMinute))}
                  className={cn(
                    "w-full rounded-md px-2 py-1.5 text-start text-xs font-medium tabular-nums transition-colors",
                    isSelected ? "bg-brand text-white font-semibold" : "text-foreground hover:bg-muted"
                  )}
                >
                  {label}
                </button>
              )
            })}
          </div>
          <div className="max-h-48 overflow-y-auto rounded-lg border border-border p-1">
            {MINUTES.map((m) => {
              const isSelected = parsed?.m === m
              return (
                <button
                  key={m}
                  type="button"
                  onClick={() => {
                    onChange(formatHm(selectedHour, m))
                    setOpen(false)
                  }}
                  className={cn(
                    "w-full rounded-md px-2 py-1.5 text-start text-xs font-medium tabular-nums transition-colors",
                    isSelected ? "bg-brand text-white font-semibold" : "text-foreground hover:bg-muted"
                  )}
                >
                  :{String(m).padStart(2, "0")}
                </button>
              )
            })}
          </div>
        </div>
      </PopoverContent>
    </Popover>
  )
}
