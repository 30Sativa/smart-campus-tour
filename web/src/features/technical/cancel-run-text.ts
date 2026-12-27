/** Cancelling a POI check run or a route test run: one sentence for both, only the name differs. */
export const cancelRunText = {
  title: (name: string) => `Hủy lần chạy thử ${name}?`,
  description: (robotCode: string) => `Lệnh di chuyển trên ${robotCode} sẽ bị hủy. Bạn có thể chạy lại sau khi hủy.`,
  confirm: 'Hủy lần chạy',
  busy: 'Đang hủy…',
} as const
