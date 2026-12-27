import type { PhysicalRobotConnectionStatus } from './api/robots'

export const connectionStatusLabel = (status: PhysicalRobotConnectionStatus) => ({
  UNCONFIRMED: 'Chưa xác nhận kết nối',
  CONNECTED: 'Trực tuyến',
  DISCONNECTED: 'Đã xác nhận · Mất kết nối',
  AWAITING_DATA: 'Đã xác nhận · Chưa nhận dữ liệu',
  WRONG_MAP: 'Sai bản đồ',
})[status]

/** The Staff overview's Robot card (2.3): the server's readiness, said for someone who asks Technical to fix it. */
export const staffReadinessText = {
  ready: (mapLabel: string | null) => mapLabel ? `Sẵn sàng · ${mapLabel}` : 'Sẵn sàng',
  notReady: 'Chưa sẵn sàng · báo Kỹ thuật',
}
