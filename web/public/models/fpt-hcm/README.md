# ĐH FPT HCM tầng 1 — mô hình 3D cho Digital Twin

`fpt-hcm-tang1.glb` là mô hình tầng 1 Đại học FPT HCM mà trang Staff `/staff/digital-twin`
hiển thị khi chọn **Bản đồ 3D → ĐH FPT HCM tầng 1**.

## Nguồn gốc

- Dựng từ **sơ đồ 2D** tầng 1 (ảnh mặt bằng), bản v13: vỏ tường liền, cầu thang một vế
  giữa phòng 112 và sảnh bắc, lan can thép có khe, trụ thẳng hàng, không có mái.
- Đây **không phải** bản đồ khảo sát và **không phải** bản đồ của robot (ROS `map`).
  Kích thước lấy theo tỉ lệ của sơ đồ, sai số có thể vài chục cm.

## Hệ toạ độ

- Đơn vị mét. glTF Y hướng lên; glTF x = x của sơ đồ, glTF z = −y của sơ đồ (không lật gương).
- Khung bao: x −73,05…87,25 m, z −65,30…12,50 m, mặt sàn y = 0, tường cao 3,2 m.
- `FPT_HCM_F1_FIT` trong `src/features/digital-twin/campus-model.ts` dùng đúng các số này.

## Định dạng

- Một mesh cho mỗi lớp (`wall`, `room_wall`, `column`, `stair`, `rail`, `floor`, `room_floor`,
  `door`, `pond`, `bench_base`, `bench_seat`), mỗi lớp một vật liệu PBR có tên `FPT …`.
  `prepareCampusModel` chọn vật thể đổ bóng theo tên vật liệu.
- Pháp tuyến phẳng, `KHR_mesh_quantization` (vị trí uint16, sai số ≤ 1,3 mm; pháp tuyến int8),
  khoảng 60 nghìn tam giác, 2,1 MB. GLTFLoader của three.js đọc trực tiếp, không cần decoder.

## Bản đồ robot đã khớp

- `tang-1-khu-1-v1` (Tầng_1 khu_1, `khu1.yaml` + `khu1.pgm`, gán cho amr_05): phủ hành lang
  phía nam, đoạn chéo tây nam và đầu hành lang phía đông. Khớp ngày 07/12/2026 bằng cách đặt
  mép vùng trống của bản đồ lên mép sàn hành lang của mô hình (quay −7,2°, tỉ lệ 1,003): trung vị
  0,27 m, 82% trong 0,5 m; ngã tư nam–đông lệch 0,46 m. Phép biến đổi nằm ở `KHU1_ON_FPT_F1`
  trong `src/features/digital-twin/map-config.ts`.
- Bản đồ khác (khu khác của tầng 1) cần khớp riêng và thêm một mục `MAP_CONFIGS` với
  `scene.modelKey: 'fpt-hcm-f1'`. Đổi mô hình hoặc bản đồ thì phải khớp lại.
