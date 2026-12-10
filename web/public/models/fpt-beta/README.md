# Quán Cafe Beta — mô hình 3D cho Digital Twin (`betea-v2`)

`fpt-beta-lobby.glb` (~246 KB, nén lượng tử hoá `KHR_mesh_quantization`) cùng lớp chi tiết nội thất
3D `BetaDecor.tsx` là mô hình **Quán Cafe Beta** mà trang Staff `/staff/digital-twin` hiển thị khi
chọn **Bản đồ 3D → Quán Cafe Beta**.

## Dựng khớp ảnh chụp thực tế tại quán & bản đồ LiDAR `betea-v2`

- Dựng **trực tiếp 1:1 trên hệ toạ độ mét của ROS `map`** từ gói bản đồ thực tế `betea-v2.zip`
  (`map_test_edit.yaml` + `map_test_edit.pgm`, kích thước `408×592` ở độ phân giải `0,05 m/ô`,
  gốc `origin: [-6.43, -15, 0]`, SHA-256 `a46c0545…0a1dd227`) kết hợp ảnh chụp thực địa từ cửa kính
  chính ("chấm vàng"):
  - **Sàn đá granite xám nâu bóng** xuyên suốt từ hành lang ngoài cửa kính vào bên trong quán.
  - **Vách & cửa kính cường lực không khung** tại lối vào phía Tây, có kẹp bản lề inox góc, tay
    co thuỷ lực trên và tay nắm ống inox dọc.
  - **Quầy thu ngân gỗ nâu trầm bo góc tròn** đặt trên **bục đá đen giật cấp bo góc**, mặt bàn đá
    trắng kem có standee menu để bàn & màn hình POS; phía trên là **trần thạch cao trắng giật cấp bo
    tròn** có đèn âm trần và **bảng menu treo nghiêng** (lưới món nền kem + ô quảng cáo đỏ bên phải).
  - **Khu pha chế inox, tủ mát nước ngọt Pepsi xanh dương cửa kính phát sáng & tủ kem trắng** đặt
    ngay cạnh quầy gỗ trước mảng **vách kính đen viền tường đỏ đô**.
  - **11 bộ bàn vuông gỗ sồi sáng chân sắt đen + ghế gỗ sồi nệm xám** đặt đúng 11 ô vật cản LiDAR
    (`#2..#12`), kèm **dãy ghế băng dài nệm tựa lưng màu đỏ đô** chạy dọc tường kem phía Bắc – Đông
    và tường cong phía Tây Nam cùng 2 máy lạnh treo tường.

## Bản đồ robot đã khớp (`map-config.ts`)

- `betea-v2` (cùng `betea-v1`, `betea-v3`, `beta-v1`, `beta-v2`): phép biến đổi đồng nhất 1:1
  (`theta = 0, scale = 1, x0 = 0, y0 = 0`) sang `BETA_FIT` (`width = 15 m, centerX = 2.2 m,
  centerZ = 2 m, floorY = 0`), giữ thông thoáng toàn bộ 22 điểm dừng POI và hành lang di chuyển của
  robot trong quán.
