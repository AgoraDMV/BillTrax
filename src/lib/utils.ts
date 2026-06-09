import { clsx, type ClassValue } from "clsx"
import { twMerge } from "tailwind-merge"

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs))
}

// Format a DATE-only string ("YYYY-MM-DD") from the database.
// Uses the local Date constructor to avoid UTC-midnight timezone shifting.
// Congressional dates are Eastern calendar dates reduced to YYYY-MM-DD by the
// data publisher — no time component, no timezone conversion needed.
export function formatDate(dateStr: string, opts?: Intl.DateTimeFormatOptions): string {
  const parts = dateStr.split("T")[0].split("-").map(Number)
  return new Date(parts[0], parts[1] - 1, parts[2]).toLocaleDateString("en-US", opts)
}
