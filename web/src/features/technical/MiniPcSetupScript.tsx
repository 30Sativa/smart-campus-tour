import { ConfirmationDialog } from '../../components/ui/ConfirmationDialog'
import { CopyButton } from '../../components/ui/CopyButton'
import { buttonClass } from '../../components/ui/ui-classes'
import { credentialText, scriptText } from './technical-format'
import './technical-dialogs.css'

/** What the MiniPC needs about the robot's assigned map; the package fields are null until the map list loads. */
export type MiniPcSetup = { mapKey: string; frameId: string; mapVersionId: string; packageFileName: string | null; packageSha256: string | null }

/**
 * A value with its copy button. The check on the button is the whole answer, so the one-time key is
 * never echoed in a notice.
 */
export function CopyValue({ label, value }: { label: string; value: string }) {
  return <span className="flex items-center gap-1.5"><span className="min-w-0 break-all font-mono">{value}</span><CopyButton text={value} kind="ghost" ariaLabel={`Sao chép ${label}`} className="shrink-0" /></span>
}

/** A shell command on its own line with a copy button. */
export function CommandLine({ command, copyLabel }: { command: string; copyLabel: string }) {
  return (
    <div className="flex items-start gap-2 rounded-md border border-[#e2e8f0] bg-white p-2">
      <code className="min-w-0 flex-1 break-all font-mono text-xs text-[#0f172a]">{command}</code>
      <CopyButton text={command} label="Sao chép" ariaLabel={copyLabel} />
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
          <CopyValue label={scriptText.labels.credential} value={secret} />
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
