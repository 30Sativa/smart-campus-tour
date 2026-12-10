import { useEffect } from 'react'

/** Put before the page's tab title while a ballot takes votes. */
export const VOTING_TAB_PREFIX = '(Đang bầu) '

/**
 * ADR-0091 (update 2026-12-10): while `active`, the browser tab reads "(Đang bầu) <title>", so a viewer on another tab
 * sees that a ballot is open. Only the document title changes, not the page title store, so no route announcement fires.
 * `title` is the page's own title: when it changes the prefix is put back on the new one.
 */
export function useVotingTabTitle(active: boolean, title: string) {
  useEffect(() => {
    if (!active) return
    const base = document.title
    document.title = VOTING_TAB_PREFIX + base
    return () => {
      // Leave the title alone if something else renamed the tab meanwhile.
      if (document.title === VOTING_TAB_PREFIX + base) document.title = base
    }
  }, [active, title])
}
