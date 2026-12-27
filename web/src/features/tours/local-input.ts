/** Date-field helpers in the browser's own zone. A printed date or time goes through `components/ui/date-time.ts` (campus time). */

export const pad = (value: number) => String(value).padStart(2, '0')

/** `yyyy-mm-dd` of a local date. */
export function dayKey(date: Date): string {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
}

/** ISO instant → value for `<input type="datetime-local">`. */
export function toLocalInput(value?: string | null): string {
  if (!value) return ''
  const d = new Date(value)
  if (!Number.isFinite(d.getTime())) return ''
  return `${dayKey(d)}T${pad(d.getHours())}:${pad(d.getMinutes())}`
}

/** `<input type="datetime-local">` value → ISO instant, or '' when empty/invalid. */
export function fromLocalInput(value: string): string {
  if (!value) return ''
  const d = new Date(value)
  return Number.isFinite(d.getTime()) ? d.toISOString() : ''
}
