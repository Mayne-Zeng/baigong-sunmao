import type { Note } from './types'

const pad = (n: number) => String(n).padStart(2, '0')

// The calendar uses the reader's local date, not the UTC prefix of the stored instant.
export function localDay(date: Date) {
  return [date.getFullYear(), pad(date.getMonth() + 1), pad(date.getDate())].join('-')
}

export function createdDay(note: Note) {
  const date = new Date(note.createdAt ?? '')
  return Number.isFinite(date.getTime()) ? localDay(date) : ''
}

export function clock(instant?: string) {
  const date = new Date(instant ?? '')
  return Number.isFinite(date.getTime()) ? pad(date.getHours()) + ':' + pad(date.getMinutes()) : '时间未知'
}

export function dateOf(day: string) {
  return new Date(day + 'T12:00:00')
}

export function monthStart(day: string, offset = 0) {
  const d = dateOf(day)
  return new Date(d.getFullYear(), d.getMonth() + offset, 1, 12)
}

export function calendarDays(day: string) {
  const month = monthStart(day)
  const offset = (month.getDay() + 6) % 7
  return Array.from({ length: 42 }, (_, i) =>
    localDay(new Date(month.getFullYear(), month.getMonth(), i + 1 - offset, 12)),
  )
}

export function memoTitle(body: string) {
  const line = body.split('\n').find((text) => text.trim())?.trim() ?? ''
  return line.replace(/^#{1,6}\s+|^>\s+|^[-*+]\s+(\[[ xX]\]\s+)?/, '').replace(/(\*\*|~~|`)/g, '') || line
}
