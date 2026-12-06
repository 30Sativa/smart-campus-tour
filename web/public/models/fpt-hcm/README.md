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

## Chưa có

- Chưa có bản đồ robot nào được hiệu chỉnh với mô hình này, nên robot thật và Tour không vẽ
  trên nó. Khi có bản đồ ROS của tầng 1, đo ba điểm mốc, `fitAffine(...)` và thêm một mục
  `MAP_CONFIGS` với `scene.modelKey: 'fpt-hcm-f1'` (xem đầu `map-config.ts`).
