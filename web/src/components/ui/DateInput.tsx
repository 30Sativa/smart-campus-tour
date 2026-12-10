import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react'
import type { InputHTMLAttributes } from 'react'
import { createPortal } from 'react-dom'
import { CalendarDays } from 'lucide-react'
import { inputClass } from './ui-classes'
import { campusDateKey, isoToDisplay, maskDateText, parseDisplayDate } from './date-time'
import { DateCalendar } from './DateCalendar'

/**
 * A date field that always reads dd/mm/yyyy.
 *
 * `<input type="date">` prints its value in the browser's language, so a Staff
 * laptop set to English shows mm/dd/yyyy. This is a plain text field with a
 * dd/mm/yyyy mask instead, and no library. Its contract is the native one:
 * `value` is `yyyy-mm-dd` or `''`, and `onChange` receives `yyyy-mm-dd` once a
 * real date is typed and `''` while the text is incomplete or not a date.
 * Like the native field, a date outside `min`/`max` is still reported, and the
 * field is marked invalid so a form cannot submit it.
 *
 * Clicking the field or its calendar icon, or pressing ArrowDown in it, opens a
 * month calendar (`DateCalendar`) where days outside `min`/`max` cannot be
 * picked. Typing keeps working while it is open. The calendar is rendered in
 * `document.body` so a card's overflow cannot clip it and its day buttons do
 * not become part of a wrapping `<label>`'s name.
 */

type DateInputProps = Omit<InputHTMLAttributes<HTMLInputElement>, 'type' | 'value' | 'defaultValue' | 'onChange' | 'min' | 'max'> & {
  value: string
  onChange: (value: string) => void
  min?: string
  max?: string
  /** Why a day before `min` cannot be picked: its tooltip in the calendar and part of the field's message. */
  minHint?: string
}

const GAP = 4
const EDGE = 8

export function DateInput({ value, onChange, min, max, minHint, className = inputClass, onBlur, onClick, onKeyDown, style, ...rest }: DateInputProps) {
  const [text, setText] = useState(() => isoToDisplay(value))
  const [shownValue, setShownValue] = useState(value)
  const [touched, setTouched] = useState(false)
  const [open, setOpen] = useState(false)
  const [active, setActive] = useState('')
  const input = useRef<HTMLInputElement | null>(null)
  const popover = useRef<HTMLDivElement>(null)
  const focusGridOnOpen = useRef(false)
  const calendarId = useId()

  // A new value from the parent (reset, preset button) replaces the text. A value
  // this field reported itself already matches what is typed, so it is left alone.
  if (value !== shownValue) {
    setShownValue(value)
    if (value !== parseDisplayDate(text)) setText(isoToDisplay(value))
  }

  const parsed = parseDisplayDate(text)
  const outOfRange = parsed !== '' && ((min != null && min !== '' && parsed < min) || (max != null && max !== '' && parsed > max))
  const unreadable = text !== '' && parsed === ''
  const message = unreadable ? 'Nhập ngày theo dạng dd/mm/yyyy.'
    : outOfRange ? `${minHint && min && parsed < min ? `${minHint}. ` : ''}Chọn ngày${min ? ` từ ${isoToDisplay(min)}` : ''}${max ? ` đến ${isoToDisplay(max)}` : ''}.`
      : ''
  const showInvalid = rest['aria-invalid'] ?? ((touched && unreadable) || outOfRange ? true : undefined)
  const locked = !!rest.disabled || !!rest.readOnly
  const today = campusDateKey(new Date())

  const report = (next: string) => {
    setShownValue(next)
    if (next !== value) onChange(next)
  }

  const openCalendar = (focusGrid: boolean) => {
    if (locked) return
    if (!open) {
      // Start on the picked day, else today kept inside min/max.
      const start = parsed || value || (min && today < min ? min : max && today > max ? max : today)
      setActive(start)
      setOpen(true)
    }
    if (focusGrid) {
      if (open) popover.current?.querySelector<HTMLButtonElement>('[data-date][tabindex="0"]')?.focus()
      else focusGridOnOpen.current = true
    }
  }

  const close = (refocus: boolean) => {
    setOpen(false)
    if (refocus) input.current?.focus()
  }

  // Keep the calendar under the field (or above it when there is no room below) while the page scrolls.
  useLayoutEffect(() => {
    if (!open) return
    const place = () => {
      const anchor = input.current
      const panel = popover.current
      if (!anchor || !panel) return
      const box = anchor.getBoundingClientRect()
      const below = box.bottom + GAP
      const top = below + panel.offsetHeight > window.innerHeight - EDGE && box.top - GAP - panel.offsetHeight >= EDGE
        ? box.top - GAP - panel.offsetHeight
        : below
      const left = Math.max(EDGE, Math.min(box.left, window.innerWidth - panel.offsetWidth - EDGE))
      panel.style.top = `${top}px`
      panel.style.left = `${left}px`
    }
    place()
    if (focusGridOnOpen.current) {
      focusGridOnOpen.current = false
      popover.current?.querySelector<HTMLButtonElement>('[data-date][tabindex="0"]')?.focus()
    }
    window.addEventListener('scroll', place, true)
    window.addEventListener('resize', place)
    return () => {
      window.removeEventListener('scroll', place, true)
      window.removeEventListener('resize', place)
    }
  }, [open])

  // A press anywhere outside the field and the calendar closes it.
  useEffect(() => {
    if (!open) return
    const onPress = (event: PointerEvent) => {
      const target = event.target as Node
      if (input.current?.parentElement?.contains(target) || popover.current?.contains(target)) return
      setOpen(false)
    }
    document.addEventListener('pointerdown', onPress)
    return () => document.removeEventListener('pointerdown', onPress)
  }, [open])

  return (
    <span
      className="relative block"
      onBlur={(event) => {
        // Focus moved on to another control (Tab): close. Staying inside the field or the calendar keeps it open.
        const next = event.relatedTarget as Node | null
        if (!next || event.currentTarget.contains(next) || popover.current?.contains(next)) return
        setOpen(false)
      }}
    >
      <input
        {...rest}
        type="text"
        role="combobox"
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={open ? calendarId : undefined}
        inputMode="numeric"
        autoComplete="off"
        placeholder={rest.placeholder ?? 'dd/mm/yyyy'}
        maxLength={10}
        value={text}
        aria-invalid={showInvalid}
        className={className}
        // Room for the calendar icon; inline so it beats a page's own input padding.
        style={{ paddingRight: '2.5rem', ...style }}
        ref={(element) => {
          input.current = element
          element?.setCustomValidity(message)
        }}
        onClick={(event) => {
          openCalendar(false)
          onClick?.(event)
        }}
        onKeyDown={(event) => {
          if (event.key === 'ArrowDown') {
            event.preventDefault()
            openCalendar(true)
          } else if (event.key === 'Escape' && open) {
            event.preventDefault()
            event.stopPropagation()
            close(false)
          }
          onKeyDown?.(event)
        }}
        onChange={(event) => {
          const next = maskDateText(event.target.value)
          setText(next)
          const nextValue = parseDisplayDate(next)
          if (nextValue && open) setActive(nextValue)
          report(nextValue)
        }}
        onBlur={(event) => {
          setTouched(true)
          onBlur?.(event)
        }}
      />
      {/* The field itself opens the calendar for keyboard and screen-reader users, so this icon is a mouse shortcut only. */}
      <button
        type="button"
        tabIndex={-1}
        aria-hidden="true"
        title="Mở lịch"
        disabled={locked}
        className="absolute right-0 bottom-0 grid h-10 w-10 place-items-center rounded-r-xl text-[#64748b] transition-colors hover:text-[#2d719e] disabled:cursor-not-allowed disabled:text-[#cbd5e1]"
        onMouseDown={(event) => event.preventDefault()}
        onClick={() => {
          input.current?.focus()
          if (open) setOpen(false)
          else openCalendar(false)
        }}
      >
        <CalendarDays size={18} />
      </button>
      {open && createPortal(
        <DateCalendar
          ref={popover}
          id={calendarId}
          value={parsed}
          active={active}
          today={today}
          min={min}
          max={max}
          minHint={minHint}
          onActive={setActive}
          onPick={(iso) => {
            setText(isoToDisplay(iso))
            setTouched(true)
            report(iso)
            close(true)
          }}
          onClose={() => close(true)}
        />,
        document.body,
      )}
    </span>
  )
}
