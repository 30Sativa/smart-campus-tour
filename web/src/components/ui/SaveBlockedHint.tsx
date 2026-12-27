// Lucian UX/UI Prompt #244 · MIT License (c) 2026 Seokwoooo · https://lucianlabs.dev/uxui-prompt/#244
/**
 * Beside a disabled save button: what is still missing, so a greyed-out button never leaves the reader guessing.
 * It is the button's description (pass the same `id` to its aria-describedby), not a live region, so a screen
 * reader hears it on reaching the button instead of on every keystroke.
 *
 * Port of Lucian #244's error summary: the block unfolds rather than appearing all at once, so the save row does
 * not jump under the pointer, and from two items up it counts them and prints one chip each instead of one
 * run-on sentence. The element's red alert card, its shake and its jump-to-the-field links are left out: these
 * buttons stay disabled until the form is complete, so there is no failed press to answer, and every field
 * already says its own refusal beside itself. One item keeps the plain sentence it always had, which needs no
 * count. It folds out but not away, so an empty hint takes no room in the save row at all.
 */
export function SaveBlockedHint({ id, missing, lead = 'Chưa lưu được', tone = 'danger' }: {
  id: string; missing: string[]; lead?: string
  /** `neutral` for what a form simply still needs (grey); the default red is for a real refusal. */
  tone?: 'danger' | 'neutral'
}) {
  if (!missing.length) return null
  const neutral = tone === 'neutral'
  return (
    <div
      id={id}
      className="mr-auto grid min-w-0 grid-rows-[1fr] transition-[grid-template-rows] duration-300 ease-[cubic-bezier(0.3,1,0.4,1)] starting:grid-rows-[0fr] motion-reduce:transition-none"
    >
      <div className={`min-h-0 overflow-hidden text-xs ${neutral ? 'text-[#64748b]' : 'text-[#b23e18]'}`}>
        {missing.length < 2
          ? <p>{lead}: {missing[0]}.</p>
          : <>
            <p className="font-semibold">{lead} ({missing.length} việc):</p>
            <ul className="mt-1 flex flex-wrap gap-1">
              {missing.map(item => (
                <li key={item} className={`ui-chip-in rounded-md px-1.5 py-0.5 ${neutral ? 'bg-[#f1f5f9]' : 'bg-[#fbeeec]'}`}>{item}</li>
              ))}
            </ul>
          </>}
      </div>
    </div>
  )
}
