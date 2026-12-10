/**
 * A Technical list table: quiet header on a faint band, roomy rows, and below 768px each row becomes a card
 * (the header is kept for screen readers only).
 */
export const techTable = {
  table: 'w-full text-left max-md:block',
  head: 'border-b border-[#f1f5f9] bg-[#fbfcfd] max-md:sr-only',
  th: 'px-4 py-2.5 text-xs font-semibold whitespace-nowrap text-[#5b6b7f]',
  body: 'divide-y divide-[#f1f5f9] max-md:block',
  row: 'align-top transition-colors duration-150 hover:bg-[#fafcfe] motion-reduce:transition-none max-md:grid max-md:gap-2 max-md:px-4 max-md:py-3.5',
  td: 'px-4 py-[13px] text-[13px] text-[#2d3748] max-md:p-0',
  name: 'text-sm font-semibold text-[#0f172a]',
  sub: 'text-[11.5px] text-[#5b6b7f]',
} as const
