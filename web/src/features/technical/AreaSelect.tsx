import { inputClass } from '../../components/ui/ui-classes'

/** One area or map version to narrow a Technical page to, with how many of its rows still wait for work. */
export type AreaOption = { id: string; label: string; pending: number }

/**
 * The areas used to sit on screen as a tab strip, and a campus with a dozen of them wrapped into a long
 * scrolling row above the figures. One list keeps the choice to a single line; each option carries its own
 * waiting count, said in the words of the page that owns it ("chờ kiểm chứng", "chờ chạy thử").
 */
export function AreaSelect({ id, label, pendingLabel, areas, value, onChange }: {
  id: string
  label: string
  pendingLabel: string
  areas: AreaOption[]
  value: string
  onChange: (id: string) => void
}) {
  return (
    // On a phone the label sits above so the list can take the full width and still show a long map name whole.
    <div className="flex w-full min-w-0 flex-col items-stretch gap-1 sm:w-auto sm:flex-row sm:items-center sm:gap-2">
      <label className="text-[12.5px] font-medium whitespace-nowrap text-[#475569]" htmlFor={id}>{label}</label>
      <select id={id} value={value} onChange={event => onChange(event.target.value)}
        className={`${inputClass} min-h-9 w-full min-w-0 truncate py-1.5 text-[13px] font-semibold whitespace-nowrap sm:w-auto sm:max-w-[400px]`}>
        {areas.map(area => <option key={area.id} value={area.id}>{area.pending > 0 ? `${area.label} (${area.pending} ${pendingLabel})` : area.label}</option>)}
      </select>
    </div>
  )
}
