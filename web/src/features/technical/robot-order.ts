/**
 * The order the Technical overview cards and the robot table show robots in, by the server's `connectionStatus`: the
 * same field `connectionStatusView` and `connectionStatusLabel` turn into "Trực tuyến", "Ngoại tuyến" and the rest.
 *
 * 1. CONNECTED (Trực tuyến): the robots someone can work with now.
 * 2. WRONG_MAP (Sai bản đồ): the robot reports, but on another map; it needs a fix and is closest to working.
 * 3. DISCONNECTED (Ngoại tuyến / Mất kết nối): it was connected and went silent, a fault to look at.
 * 4. AWAITING_DATA (Chưa nhận dữ liệu): confirmed once, nothing heard since the server started; often just not on yet.
 * 5. UNCONFIRMED (Chưa xác nhận kết nối): never connected with its key, a setup still to finish.
 * Any status this page does not know comes last.
 */
const connectionRank: Record<string, number> = { CONNECTED: 0, WRONG_MAP: 1, DISCONNECTED: 2, AWAITING_DATA: 3, UNCONFIRMED: 4 }
const UNKNOWN_RANK = 5

export const connectionOrder = (status: string) => connectionRank[status] ?? UNKNOWN_RANK

/** A copy with online robots first; robots in the same state keep the order they came in (Array.sort is stable). */
export function onlineRobotsFirst<T extends { connectionStatus: string }>(robots: readonly T[]): T[] {
  return [...robots].sort((a, b) => connectionOrder(a.connectionStatus) - connectionOrder(b.connectionStatus))
}
