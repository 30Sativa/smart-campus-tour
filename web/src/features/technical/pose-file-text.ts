export const poiImportActionLabel: Record<string, string> = { CREATE: 'Tạo POI mới', NEW_REVISION: 'Thêm phiên bản', NO_CHANGE: 'Không thay đổi' }

/** The file import page's map and robot lines (round 7). */
export const poiImportText = {
  noReadyRobotOnMap: 'chưa có robot sẵn sàng',
  robotOption: (robot: { displayName?: string | null; robotCode: string }, readyHere: boolean | null) =>
    [robot.displayName, robot.robotCode, readyHere === null ? null : readyHere ? 'sẵn sàng trên bản đồ này' : 'chưa sẵn sàng trên bản đồ này'].filter(Boolean).join(' · '),
  robotNotReady: 'Robot chưa sẵn sàng trên bản đồ này: POI vẫn nhập được nhưng không được ghi Đạt, sẽ vào hàng chờ kiểm chứng.',
}
