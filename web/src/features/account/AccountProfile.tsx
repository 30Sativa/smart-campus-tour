import type { ReactNode } from 'react'
import { PageHeader } from '../../components/ui/ConsolePrimitives'
import { AccountSettings } from './AccountSettings'

/**
 * "Hồ sơ của tôi", the same page for every signed-in role: one header, the
 * account's own cards (name and picture, password) side by side, then the cards
 * only this role has (a Staff shift, a Representative's contact), drawn with
 * `ProfileSection` so they look like the account cards. Each role's route keeps
 * its own page frame and passes what differs as props.
 */
export function AccountProfile({ description, children }: {
  /** One line on what this role's profile holds. */
  description: string
  /** The role's own `ProfileSection` cards, two to a row on a wide screen. */
  children?: ReactNode
}) {
  return (
    <>
      <PageHeader eyebrow="Tài khoản" title="Hồ sơ của tôi" description={description} />
      <AccountSettings className="lg:grid-cols-2" />
      {children && <div className="mt-3 grid gap-3 lg:grid-cols-2">{children}</div>}
    </>
  )
}
