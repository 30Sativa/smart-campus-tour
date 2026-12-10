/** The `<main>` each console shell renders; the skip link jumps here. */
export const CONSOLE_MAIN_ID = 'console-main'

/**
 * First stop for a keyboard user: hidden until focused, it skips the sidebar
 * and header and lands on the page itself. The target needs `tabIndex={-1}` so
 * focus actually moves there and the next Tab continues inside the page.
 */
export function SkipLink({ target = CONSOLE_MAIN_ID }: { target?: string }) {
  return (
    <a
      href={`#${target}`}
      data-skip-link
      onClick={(event) => {
        const main = document.getElementById(target)
        if (!main) return
        event.preventDefault()
        main.focus()
      }}
      className="fixed top-2 left-4 z-[80] -translate-y-[200%] rounded-lg bg-white px-4 py-3 text-sm font-semibold text-[#245e84] shadow-[0_8px_24px_rgba(15,23,42,0.18)] focus:translate-y-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2d719e]"
    >
      Đến nội dung chính
    </a>
  )
}
