import { Copy } from 'lucide-react'
import { API_BASE_URL } from '../../api/client'
import { ConfirmationDialog } from '../../components/ui/ConfirmationDialog'
import { copyWithNotice } from '../../components/ui/clipboard'
import { buttonClass } from '../../components/ui/ui-classes'
import { MapPackageDownloadButton } from './MapPackageDownloadButton'
import { credentialText, fleetSyncUrl, miniPcText, scriptText } from './technical-format'

/** What the MiniPC needs about the robot's assigned map; the package fields are null until the map list loads. */
export type MiniPcSetup = { mapKey: string; frameId: string; mapVersionId: string; packageFileName: string | null; packageSha256: string | null }

/** A value with its copy button. A secret is never echoed in the copy notice. */
export function CopyValue({ label, value, secret = false }: { label: string; value: string; secret?: boolean }) {
  const copy = () => copyWithNotice(value, { title: `Đã sao chép ${label}`, detail: secret ? undefined : value })
  return <span className="flex items-center gap-1.5"><span className="min-w-0 break-all font-mono">{value}</span><button type="button" title={`Sao chép ${label}`} aria-label={`Sao chép ${label}`} className="grid size-6 shrink-0 place-items-center rounded-md text-[#64748b] transition-colors hover:bg-[#f1f5f9] hover:text-[#0f172a] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#5b9dc9]" onClick={() => void copy()}><Copy size={13} aria-hidden="true" /></button></span>
}

/** A shell command on its own line with a copy button. */
export function CommandLine({ command, copyLabel }: { command: string; copyLabel: string }) {
  const copy = () => copyWithNotice(command, { title: 'Đã sao chép lệnh', detail: command })
  return (
    <div className="flex items-start gap-2 rounded-md border border-[#e2e8f0] bg-white p-2">
      <code className="min-w-0 flex-1 break-all font-mono text-xs text-[#0f172a]">{command}</code>
      <button type="button" className={buttonClass('secondary', 'sm')} aria-label={copyLabel} onClick={() => void copy()}><Copy size={13} aria-hidden="true" />Sao chép</button>
    </div>
  )
}

/**
 * The one-time key and how to install it (05/12): the install command, the five answers in the order the script asks,
 * then the map and the service. Used by the setup's MiniPC step right after a key is issued, and by the key dialog
 * after a new key. The only main button says the key is on the MiniPC; its owner then drops the key from the screen.
 */
export function MiniPcSetupScript({ robotCode, setup, secret, onDone }: { robotCode: string; setup: MiniPcSetup; secret: string; onDone: () => void }) {
  const fleet = fleetSyncUrl(API_BASE_URL)
  const urlNote = !fleet.known ? scriptText.unknownUrl : fleet.isDefault ? scriptText.keepDefault : null
  const rows: Array<{ label: string; value: string; note?: string | null }> = [
    { label: scriptText.labels.url, value: fleet.url, note: urlNote },
    { label: scriptText.labels.robotCode, value: robotCode },
    { label: scriptText.labels.mapKey, value: setup.mapKey },
    { label: scriptText.labels.frameId, value: setup.frameId },
    { label: scriptText.labels.packagePath, value: miniPcText.packagePath(setup.packageFileName), note: scriptText.packageDefault },
    { label: scriptText.labels.packageSha256, value: setup.packageSha256 ?? '-', note: scriptText.packageSha256Note },
  ]
  return (
    <section aria-label={scriptText.title} className="space-y-2.5 rounded-lg border border-[#e2e8f0] bg-[#f8fafc] p-3 text-[13px] text-[#334155] [overflow-wrap:anywhere]">
      <h4 className="font-semibold text-[#0f172a]">{scriptText.title}</h4>
      {/* The script hashes the ZIP, so it has to be on the MiniPC before the script runs. */}
      <p className="text-xs">{miniPcText.copyPackageStep(setup.packageFileName)}{setup.packageFileName && <MapPackageDownloadButton mapVersionId={setup.mapVersionId} fileName={setup.packageFileName} label={miniPcText.downloadMap(setup.packageFileName)} />}</p>
      <CommandLine command={scriptText.command} copyLabel={scriptText.copyCommand} />
      <p>{scriptText.lead}</p>
      <ol aria-label="Giá trị cho script" className="list-decimal space-y-1.5 pl-5">
        {rows.map(row => <li key={row.label}>
          <p className="font-mono text-xs text-[#64748b]">{row.label}</p>
          <CopyValue label={row.label} value={row.value} />
          {row.note && <p className="text-xs text-[#64748b]">{row.note}</p>}
        </li>)}
        <li className="rounded-md border border-amber-300 bg-amber-50 p-2 text-amber-950">
          <p className="flex flex-wrap items-center gap-2"><span className="font-mono text-xs">{scriptText.labels.credential}</span><span className="rounded-full bg-amber-200 px-2 py-0.5 text-[11px] font-semibold">{scriptText.oneTime}</span></p>
          <CopyValue label={scriptText.labels.credential} value={secret} secret />
          <p className="text-xs">{scriptText.hiddenInput}</p>
        </li>
      </ol>
      <ul className="list-disc space-y-0.5 pl-5 text-xs">
        <li>{scriptText.overwrite}</li>
        <li>{scriptText.probe}</li>
      </ul>
      <p className="text-xs font-semibold text-[#0f172a]">{scriptText.then}</p>
      <ol className="list-decimal space-y-1 pl-5 text-xs">
        <li>{miniPcText.mapStep(setup.packageFileName)}</li>
        <li>{miniPcText.scriptReloads}</li>
      </ol>
      <div className="flex justify-end"><button type="button" className={buttonClass('primary', 'sm')} onClick={onDone}>{scriptText.done}</button></div>
    </section>
  )
}

/** Closing while the one-time key is on screen loses it for good, so ask first. */
export function KeyLeaveDialog({ robotCode, onConfirm, onCancel }: { robotCode: string; onConfirm: () => void; onCancel: () => void }) {
  return <ConfirmationDialog open tone="danger" withReason={false} title={credentialText.leaveTitle} description={credentialText.leaveDescription(robotCode)}
    confirmLabel={credentialText.leaveConfirm} onConfirm={onConfirm} onCancel={onCancel} />
}
