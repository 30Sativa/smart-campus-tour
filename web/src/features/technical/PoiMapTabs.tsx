import { inputClass } from '../../components/ui/ui-classes'

export type PoiMapTab = { id: string; label: string; pending: number }

/** Select the POI map version with its pending verification count. */
export function PoiMapTabs({ tabs, value, onChange, label, panelId }: { tabs: PoiMapTab[]; value: string; onChange: (id: string) => void; label: string; panelId: string }) {
  return (
    <select id="poi-map-select" aria-label={label} aria-controls={panelId} className={`${inputClass} max-w-full sm:w-80`}
      value={value} onChange={event => onChange(event.target.value)}>
      {tabs.map(tab => <option key={tab.id} value={tab.id}>
        {tab.label}{tab.pending > 0 ? `, ${tab.pending} chờ kiểm chứng` : ''}
      </option>)}
    </select>
  )
}
