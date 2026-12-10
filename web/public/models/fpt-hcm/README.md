# ĐH FPT HCM tầng 1 — mô hình 3D cho Digital Twin

`fpt-hcm-tang1.glb`, gói 41 asset 3D thật `fpt-tang1-assets.glb` (xem `CREDITS.md`) và lớp cảnh
quan `FptDecor.tsx` là mô hình tầng 1 Phân hiệu Trường Đại học FPT tại Khu Công nghệ cao TP.HCM
mà trang Staff `/staff/digital-twin` hiển thị khi chọn **Bản đồ 3D → ĐH FPT HCM tầng 1**.

## Nguồn gốc & Bộ Asset 3D Thật Tầng 1

- Khung kiến trúc `fpt-hcm-tang1.glb` dựng từ **sơ đồ 2D** tầng 1 (bản v13): vỏ tường bê tông
  trắng ấm chuẩn kiến trúc xanh Võ Trọng Nghĩa, hành lang đá terrazzo sáng, cầu thang một vế giữa
  phòng 112 và sảnh bắc, lan can thép, hệ cột bán lộ thiên và hồ sen xanh ngọc.
- Gói asset 3D `fpt-tang1-assets.glb` (~1,03 MB, nén `EXT_meshopt_compression` + `EXT_texture_webp`,
  đóng gói qua `web/scripts/pack-fpt-tang1-assets.mjs`) gồm **41 mô hình 3D thật**:
  - **32 mô hình CC0 từ Poly Haven:** bàn ghế phòng học (`SchoolDesk_01`, `SchoolChair_01`), bàn
    làm việc/phòng lab, tủ hồ sơ & laptop (`metal_office_desk`, `drawer_cabinet`, `classic_laptop`,
    `Television_01`), bộ bàn ghế café sân trường (`outdoor_table_chair_set_01`), bàn dài picnic gỗ
    (`wooden_picnic_table`), ghế công viên & ghế kiến trúc (`painted_wooden_bench`,
    `modular_street_seating`), xe cà phê khuôn viên (`CoffeeCart_01`), ghế quầy bar
    (`wooden_stool_01`), kệ sách thư viện mở (`wooden_bookshelf_worn`), sofa – ghế bành – đôn đọc
    sách khu tự học (`Sofa_01`, `GreenChair_01`, `ArmChair_01`, `Ottoman_01`,
    `modern_coffee_table_01`), bàn ghế Canteen & phòng họp (`dining_table`, `WoodenTable_01`,
    `round_wooden_table_01`, `gallinera_chair`), kệ trưng bày đồ án sinh viên
    (`wooden_display_shelves_01`), cây Kim Tiền – Calathea – Dương Xỉ – Hồng Môn – chậu cây nội
    thất (`pachira_aquatica_01`, `calathea_orbifolia_01`, `fern_02`, `anthurium_botany_01`,
    `potted_plant_04`), tảng đá rêu viền hồ sen (`rock_moss_set_01`), bồn cây mặt đứng & bụi cây
    nhiệt đới (`planter_box_01`, `shrub_02`) cùng đèn cột sân vườn (`street_lamp_01`).
  - **9 mô hình đặc trưng tầng 1 ĐH FPT TP.HCM:** **Trống Đồng Hy Cương** chạm ngôi sao 14 cánh
    trên bệ đá granite tại sảnh Nam (`asset_trong_dong`), **quầy lễ tân & tuyển sinh 3 màu FPT**
    (`asset_fpt_reception`), **giàn pergola gỗ phủ dây leo** sân trong (`asset_fpt_pergola`),
    **quầy tiện lợi 7-Eleven & tủ mát** tại khu dịch vụ cánh Đông (`asset_fpt_7eleven_kiosk`),
    **trụ biển chỉ dẫn cam FPT** (`asset_fpt_totem`), **dù che nắng sân trường 8 nan**
    (`asset_fpt_parasol_cream`, `asset_fpt_parasol_orange`), **hoa sen 16 cánh & lá sen**
    (`asset_lotus_flower`, `asset_lotus_pad`) trên Hồ Sen viền đá rêu tự nhiên và sàn gỗ ngắm cảnh.
  - **Cây bóng mát 3D tán dày, mảng xanh rủ mặt đứng Võ Trọng Nghĩa & sinh viên 3D:** 103 cây nhiệt
    đới & cây hoa 3D (`public/models/fpt-campus/trees/{shade-a,shade-b,shade-c,flower-a}.glb`,
    đã xử lý mipmap alpha để giữ tán lá xanh dày từ mọi độ cao), dải cây rủ từ lam bồn cây tầng trên,
    11 cây cọ cảnh lối vào chính và 18 nhân vật sinh viên – giảng viên – bảo vệ 3D
    (`public/models/fpt-campus/people/`).
  - **7 góc nhìn tầng 1 (`FPT_CAMERA_SPOTS`):** Thanh chọn góc nhìn nhanh trên khung 3D giúp hạ
    camera xuống sát tầm mắt tầng 1 (zoom gần tới `1,7 m`) tại Hồ Sen, Quảng trường & Giàn gỗ,
    Sảnh Trống Đồng, Sảnh Bắc & Lễ tân FPT, Thư viện – 7-Eleven – Canteen và Hội trường – Phòng Lab.

## Hệ toạ độ & Hiệu năng

- Đơn vị mét. glTF Y hướng lên; glTF x = x của sơ đồ, glTF z = −y của sơ đồ (`FPT_HCM_F1_FIT`
  trong `src/features/digital-twin/campus-model.ts`).
- Tổng dung lượng tải mô hình kiến trúc (`2,07 MB`) + gói 41 asset (`1,03 MB`) là **3,10 MB**
  (ngưỡng < 4 MB). Toàn bộ asset được vẽ bằng `InstancedMesh` tĩnh và nướng bóng đổ mặt trời một
  lần khi tải xong để giữ số draw call dưới ngưỡng hiệu năng (< 300 draw call).

## Bản đồ robot đã khớp

- `tang-1-khu-1-v1` (Tầng_1 khu_1, `khu1.yaml` + `khu1.pgm`, gán cho `amr_05`): phép biến đổi nằm
  ở `KHU1_ON_FPT_F1` trong `src/features/digital-twin/map-config.ts`. Tất cả vật thể sảnh và sân
  trong đều giữ khoảng cách an toàn ngoài hành lang tuần tra `FPT_RING`.
