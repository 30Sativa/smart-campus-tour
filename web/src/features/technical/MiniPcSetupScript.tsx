// Lucian UX/UI Prompt #008 · MIT License (c) 2026 Seokwoooo · https://lucianlabs.dev/uxui-prompt/#008
import { useEffect, useRef, useState } from 'react'
import { Copy } from 'lucide-react'
import { ConfirmationDialog } from '../../components/ui/ConfirmationDialog'
import { copyWithNotice } from '../../components/ui/clipboard'
import { buttonClass } from '../../components/ui/ui-classes'
import { credentialText, scriptText } from './technical-format'
import './technical-dialogs.css'

/** What the MiniPC needs about the robot's assigned map; the package fields are null until the map list loads. */
export type MiniPcSetup = { mapKey: string; frameId: string; mapVersionId: string; packageFileName: string | null; packageSha256: string | null }

/**
 * A value with its copy button (#008): after a copy the squares turn into a drawn check, a gleam passes over the value
 * and "Đã chép" pops up for a moment. A secret is never echoed in the copy notice.
 */
export function CopyValue({ label, value, secret = false }: { label: string; value: string; secret?: boolean }) {
  const [copied, setCopied] = useState(false)
  const timer = useRef<number | undefined>(undefined)
  useEffect(() => () => window.clearTimeout(timer.current), [])
  const copy = async () => {
    if (!await copyWithNotice(value, { title: `Đã sao chép ${label}`, detail: secret ? undefined : value })) return
    setCopied(true)
    window.clearTimeout(timer.current)
    timer.current = window.setTimeout(() => setCopied(false), 1400)
  }
  return (
    <span className={`tdlg-copy flex items-center gap-1.5 ${copied ? 'is-copied' : ''}`}>
      <span className="tdlg-copy-value min-w-0 rounded break-all font-mono">{value}</span>
      <button type="button" title={`Sao chép ${label}`} aria-label={`Sao chép ${label}`} onClick={() => void copy()}
        className="tdlg-copy-btn grid size-6 shrink-0 place-items-center rounded-md text-[#64748b] hover:bg-[#f1f5f9] hover:text-[#0f172a] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#5b9dc9]">
        <Copy size={13} aria-hidden="true" className="tdlg-copy-icon" />
        <svg viewBox="0 0 24 24" aria-hidden="true" className="tdlg-copy-ok size-3.5 fill-none stroke-current stroke-3 [stroke-linecap:round] [stroke-linejoin:round]"><path d="M5 12.5l4.5 4.5L19 7.5" /></svg>
        <span aria-hidden="true" className="tdlg-copy-tip">Đã chép</span>
      </button>
    </span>
  )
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
 * The one-time key and how to install it (08/12): the identity half only, the install command and the two answers in
 * the order the script asks. Used by the setup's MiniPC step right after a key is issued, and by the key dialog after a
 * new key. The only main button says the key is on the MiniPC; its owner then drops the key from the screen.
 */
export function MiniPcSetupScript({ robotCode, secret, onDone }: { robotCode: string; secret: string; onDone: () => void }) {
  return (
    <section aria-label={scriptText.title} className="space-y-2.5 rounded-lg border border-[#e2e8f0] bg-[#f8fafc] p-3 text-[13px] text-[#334155] [overflow-wrap:anywhere]">
      <h4 className="font-semibold text-[#0f172a]">{scriptText.title}</h4>
      <CommandLine command={scriptText.command} copyLabel={scriptText.copyCommand} />
      <ol aria-label="Giá trị cho script" className="list-decimal space-y-1.5 pl-5">
        <li>
          <p className="font-mono text-xs text-[#64748b]">{scriptText.labels.robotCode}</p>
          <CopyValue label={scriptText.labels.robotCode} value={robotCode} />
        </li>
        <li className="rounded-md border border-amber-300 bg-amber-50 p-2 text-amber-950">
          <p className="flex flex-wrap items-center gap-2"><span className="font-mono text-xs">{scriptText.labels.credential}</span><span className="rounded-full bg-amber-200 px-2 py-0.5 text-[11px] font-semibold">{scriptText.oneTime}</span></p>
          <CopyValue label={scriptText.labels.credential} value={secret} secret />
          <p className="text-xs">{scriptText.hiddenInput}</p>
        </li>
      </ol>
      <p>{scriptText.closing}</p>
      <div className="flex justify-end"><button type="button" className={buttonClass('primary', 'sm')} onClick={onDone}>{scriptText.done}</button></div>
    </section>
  )
}

/** Closing while the one-time key is on screen loses it for good, so ask first. */
export function KeyLeaveDialog({ robotCode, onConfirm, onCancel }: { robotCode: string; onConfirm: () => void; onCancel: () => void }) {
  return <ConfirmationDialog open tone="danger" withReason={false} title={credentialText.leaveTitle} description={credentialText.leaveDescription(robotCode)}
    confirmLabel={credentialText.leaveConfirm} onConfirm={onConfirm} onCancel={onCancel} />
}
