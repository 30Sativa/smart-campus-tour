import { Download } from 'lucide-react'
import { buttonClass } from '../../components/ui/ui-classes'
import { mapText } from './technical-format'
import { useMapPackageDownload } from './use-map-package-download'

/**
 * "Tải tệp bản đồ (.zip)": the uploaded package as the server stores it. Shared by the map detail, each older version
 * in the map list (`iconOnly`, the label kept as its tooltip and name) and the robot's "Trên MiniPC" steps.
 */
export function MapPackageDownloadButton({ mapVersionId, fileName, label = mapText.download, ariaLabel, className = 'mt-1.5 block', iconOnly = false }: { mapVersionId: string; fileName: string; label?: string; ariaLabel?: string; className?: string; iconOnly?: boolean }) {
  const { busy, error, download } = useMapPackageDownload()
  return <span className={className}>
    {iconOnly
      ? <button type="button" title={label} aria-label={ariaLabel ?? label} disabled={busy} onClick={() => void download(mapVersionId, fileName)}
        className="grid size-[26px] place-items-center rounded-[7px] text-[#5b6b7f] transition-colors duration-150 hover:bg-[#f1f5f9] hover:text-[#0f172a] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#5b9dc9] disabled:opacity-50 motion-reduce:transition-none">
        <Download size={14} aria-hidden="true" />
      </button>
      : <button type="button" className={buttonClass('secondary', 'sm')} aria-label={ariaLabel} disabled={busy} onClick={() => void download(mapVersionId, fileName)}><Download size={13} aria-hidden="true" />{busy ? mapText.downloading : label}</button>}
    {error && <span role="alert" className="mt-1 block text-xs text-[#b23e31]">{error}</span>}
  </span>
}
