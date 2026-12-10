import { notify } from './toast-store'

/** Writes `text` to the clipboard; false when the browser has no clipboard here or refused (permission, insecure page). */
export async function copyText(text: string): Promise<boolean> {
  if (!navigator.clipboard?.writeText) return false
  try {
    await navigator.clipboard.writeText(text)
    return true
  } catch {
    return false
  }
}

/**
 * Copies and says how it went: the success toast only once the clipboard took
 * the text, otherwise an error toast that tells the reader to copy by hand.
 */
export async function copyWithNotice(text: string, success: { title: string; detail?: string }): Promise<boolean> {
  const copied = await copyText(text)
  if (copied) notify(success)
  else notify({ tone: 'error', title: 'Chưa sao chép được', detail: 'Trình duyệt không cho ghi vào bộ nhớ tạm. Hãy chọn nội dung trên màn hình rồi sao chép thủ công.' })
  return copied
}
