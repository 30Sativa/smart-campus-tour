export const ACCESS_CODE_LENGTH = 20
export const ACCESS_CODE_GROUP = 5

/** Letters and digits only, upper case, at most 20; the backend ignores dashes and case the same way. */
export function accessCodeChars(raw: string): string {
  return raw.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, ACCESS_CODE_LENGTH)
}

/** The code as the invitation email prints it: ABCDE-FGHIJ-KLMNO-PQRST. */
export function formatAccessCode(raw: string): string {
  return accessCodeChars(raw).match(/.{1,5}/g)?.join('-') ?? ''
}
