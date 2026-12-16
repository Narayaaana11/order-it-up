'use client';

import { useMemo } from 'react';
import { listTimeZones, isValidTimeZone } from '@/lib/countries';
import { AppSelect } from '@/components/ui/select';

interface TimeZoneSelectProps {
  value: string;
  onChange: (value: string) => void;
  id?: string;
  className?: string;
  placeholder?: string;
  disabled?: boolean;
  ariaLabel?: string;
}

/** IANA timezone select backed by Intl.supportedValuesOf('timeZone'),
 * with fallback preservation for legacy aliases. */
export function TimeZoneSelect({
  value,
  onChange,
  id,
  className,
  placeholder,
  disabled,
  ariaLabel,
}: TimeZoneSelectProps) {
  const options = useMemo(() => {
    const zones = listTimeZones();
    if (value && isValidTimeZone(value) && !zones.includes(value)) {
      return [...zones, value].sort();
    }
    return zones;
  }, [value]);

  return (
    <AppSelect
      id={id}
      value={value}
      onValueChange={onChange}
      placeholder={placeholder}
      disabled={disabled}
      aria-label={ariaLabel}
      className={className}
      options={options.map((zone) => ({ value: zone, label: zone }))}
    />
  );
}
