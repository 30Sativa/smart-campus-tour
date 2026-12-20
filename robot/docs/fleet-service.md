# Fleet service: `fleet_bridge` chạy từ lúc bật MiniPC

Trạng thái: code và test offline xong; **chưa cài lên MiniPC**. Cần một lần `sudo loginctl enable-linger`
(mục 5).

## 1. Đã có gì, thiếu gì

`fleet_bridge` (`robot/ros2_ws/src/fleet_bridge/`, `robot/docs/fleet-bridge.md`) đã tự lo phần lớn:

- **Mất mạng / backend tạm sập:** worker HTTPS giữ đúng một báo cáo, thử lại với backoff có
  jitter, rồi nối lại trên cùng stream. Không cần khởi động lại.
- **Không cần Nav2:** Fleet Sync và chẩn đoán MiniPC chạy khi chưa có gì khác. Pose để trống,
  `motionReady` là null. Độ sẵn sàng (Nav2, AMCL, bản đồ, cổng an toàn) được kiểm định kỳ, nên
  khi Nav2 lên sau thì tự thấy.
- **Đồng hồ sai lúc boot:** tạm dừng khi đồng hồ chạy lùi một chút. Lệch lớn thì dừng hẳn và
  thoát (`CLOCK_STEP_BACKWARD`), vì vậy tài liệu yêu cầu không khởi động bridge trước khi NTP
  đồng bộ (`robot/scripts/check_fleet_time_sync.py`). Với systemd-timesyncd, gói NTP cuối bị
  đánh dấu ngoại lai (`Ignored=yes`) không làm cổng thất bại nếu `NTPSynchronized=yes`,
  `PacketCount >= 2` và offset/root distance vẫn trong giới hạn (28/11/2026 một gói trễ 230 ms
  đã làm bridge tắt ~17 phút); chưa từng có mẫu được nhận thì vẫn fail-closed
  (`robot/docs/fleet-bridge.md`).
- **Lỗi không tự sửa được** (credential sai, xung đột stream, map context): thoát với mã 1. Lỗi cấu
  hình thoát với mã 2.

Còn thiếu: ai chạy nó lúc boot, ai chạy lại khi nó thoát, ai đợi NTP, và ai quyết định lúc nào nó
được nhận lệnh. Trước đây việc đó là `robot fleet [--commands]` gõ tay trong SSH.

## 2. Thiết kế

```
systemd --user (linger)          sct-fleet.service  ->  robot fleet --service   (launcher, 1 tiến trình giám sát)
                                                          │  giữ khóa "fleet" suốt đời: robot fleet tay bị từ chối
                                                          │  trước mỗi lần chạy bridge: check_fleet_time_sync.py (NTP)
                                                          │  chạy thẳng file thực thi fleet_bridge (đánh dấu SCT_FLEET_SERVICE=1)
                                                          ├─ telemetry  : lúc bình thường (online, chẩn đoán)
                                                          └─ commands   : chỉ khi "robot nav --fleet" đang giữ khóa workflow
```

- **Tận dụng launcher.** Môi trường ROS, profile, `fleet-sync.env`, gói bản đồ, credential, khóa
  chống chạy trùng và quét tiến trình đều dùng lại; không có cách cấu hình thứ hai.
- **Tự tải và nạp bản đồ (ADR-0090).** Khi Technical Staff gán hoặc đổi bản đồ trên web, backend xếp lệnh `LoadMap`.
  `fleet_bridge` nhận `LoadMap` qua `POST /api/fleet/commands/v1/poll`, tự tải gói ZIP qua `GET /api/maps/versions/{id}/package`,
  kiểm SHA-256, lưu vào `~/.config/campustour/maps/<sha256>.zip`, giải nén vào `robot_maps/`, cập nhật `runtime.env` (`MAP=`)
  và `fleet-sync.env` (`FLEET_ROBOT_MAP_KEY`/`FLEET_ROBOT_FRAME_ID`/`FLEET_MAP_PACKAGE_*`, thay đúng dòng cũ kể cả dòng
  `export `, giữ quyền tệp), gọi `robot nav-control restart` (hoặc `stop` khi gỡ gán) ngay từ trong dịch vụ `sct-fleet`,
  rồi báo kết quả về `/results`. Sau đó `ConfigWatch` tự nạp lại `fleet_bridge` theo `fleet-sync.env` mới.
  `restart` chỉ dừng nav nếu đang chạy (hoặc `stop` khi gỡ gán) và **không tự bật lại nav** (`LoadMap` dừng nav đang chạy và để tắt, ADR-0094):
  bridge ghi `map <key> installed; nav not running, start it from the web or with robot nav --fleet when ready.` và kết quả `ARRIVED` có
  `navRunning=false` (`navUp=false`). Bridge và `fleet_service` **không bao giờ** tự khởi động nav khi boot, sau `LoadMap`, hay sau `StopMapping`.
- **AWAITING_MAP.** Lệch bản đồ (`MAP_CONTEXT_MISMATCH`, mọi lần đổi bản đồ khi MiniPC còn bản đồ cũ) không làm bridge
  thoát: bridge ghi `Map on MiniPC (<key cũ>) differs from assigned map (<key mới>); waiting for LoadMap command.`
  (key mới lấy từ `errors.fields.assignedMapKey` của phản hồi 409; backend cũ không gửi thì bỏ phần trong ngoặc), dừng
  gửi telemetry, vẫn hỏi lệnh mỗi 0,5 giây ở chế độ telemetry-only (`LoadMap`, `StartMapping`, `StopMapping`; GoTo vẫn cần `robot nav --fleet`),
  poll head/camera chạy như cũ. Poll bị từ chối `STREAM_NOT_CURRENT` khi chưa có `LoadMap` không làm bridge thoát.
  Nạp xong bridge đọc lại MapKey/FrameId, ra khỏi AWAITING_MAP và gửi telemetry lại. Vì bridge không thoát, dịch vụ
  không restart vì lý do này; `robot fleet status` hiện `awaiting_map`.
- **Quét bản đồ từ web (ADR-0092, `docs/decisions/0092-robot-scans-map-from-web.md`).** Robot chưa gán bản đồ
  (đang AWAITING_MAP) nhận `StartMapping` / `StopMapping` qua cùng vòng poll telemetry-only như `LoadMap` (GoTo vẫn
  chỉ khi `robot nav --fleet`). `StartMapping`: bridge gọi `robot nav-control stop` (nav đang chạy thì dừng và chờ
  thoát), rồi `robot map-control start`: launcher chạy `robot map` (BUILD MAP, slam_toolbox) trong process group riêng,
  log ở `~/.local/state/sct-robot/map-control.log`, in `MAP_STATE=up` khi `robot map` giữ khóa workflow (`robot map`
  đang chạy sẵn thì dùng lại). Bridge chờ `/<ROBOT_ID>/map` có bản tin trong `mapping_start_timeout_sec` (60 s, tính từ
  lúc nhận lệnh) rồi báo `ARRIVED`; không có thì dừng `robot map` và báo `FAILED LAUNCH_FAILED` (`NAV_STOP_FAILED` khi
  nav không dừng). Trạng thái MAPPING: không gửi Fleet Sync pose (frame `map` lúc này là của SLAM, không phải bản đồ
  gán), `robot fleet status` hiện `mapping`; mỗi `mapping_preview_interval_sec` (2 s) bản tin OccupancyGrid mới nhất
  thành PNG xám (unknown 127, free 255, occupied 0; thu nhỏ theo khối, ô có vật cản thắng ô trống, ô trống thắng ô chưa
  biết, cạnh dài ≤ 512 px; lật dọc cho giống `.pgm`) gửi `POST /api/fleet/mapping/v1/preview`, kèm `grid` (kích thước,
  `resolution`, `origin`, `cellsPerPixel`, `knownCells` = số ô ≠ -1) và `robotPose {x, y, yaw}` từ TF map → base mới
  nhất (thiếu TF thì bỏ `robotPose`, khung vẫn gửi); không lưu khung nào ra đĩa. Poll lệnh, head/camera và chẩn đoán chạy như cũ. Nhóm lái robot bằng teleop (dưới đây), web không lái robot.
  `StopMapping`: **lưu trước, dừng sau**: `ros2 run nav2_map_server map_saver_cli -f <scans>/<areaKey>-<yyyymmdd-hhmm>
  --ros-args -r map:=/<ROBOT_ID>/map` (tối đa `mapping_save_timeout_sec` 30 s), kiểm `.yaml` + `.pgm` (yaml trỏ đúng
  tên pgm, ảnh > 0 px), nén đúng 2 tệp ở gốc ZIP, tính SHA-256, `POST /api/fleet/maps/v1/packages`, rồi
  `robot map-control stop` (SIGINT cho process group, chờ khóa workflow nhả) và báo `ARRIVED` kèm
  `packageSha256`/`mapVersionId`. Lỗi ở bước nào vẫn dừng `robot map`, báo `FAILED` (`MAP_TOPIC_SILENT`, `SAVE_FAILED`,
  `PACKAGE_INVALID`, `UPLOAD_FAILED`) và giữ tệp để nhóm xem. Hủy trên web = `StopMapping` với `discard: true`: dừng
  `robot map`, không lưu, không tải, báo `CANCELLED`. Quét xong bridge về AWAITING_MAP và **không tự bật nav**: gán bản đồ
  mới (`LoadMap`) rồi mới chạy nav. Bridge khởi động lại giữa phiên không tự phục hồi: Technical Staff hủy (hoặc
  server xếp lại lệnh); `robot map` do bridge cũ chạy vẫn sống (process group riêng) và bị `StopMapping` kế tiếp dừng,
  còn `robot fleet stop|restart` (systemd dọn cả cgroup) thì dừng luôn nó.
  Vì vậy bộ giám sát không khởi động lại bridge khi bridge còn giữ `nav-transition.lock` (đang xử lý `LoadMap`,
  `StartMapping`, `StopMapping`, `StartNav`, `StopNav` và chưa giao xong kết quả) hoặc khi `robot map` đang chạy. Cấu hình
  đổi trong lúc đó (`LoadMap` ghi `fleet-sync.env`, đổi khóa) được áp dụng sau khi bridge rảnh, tính lại từ lúc rảnh.
- **Bật/tắt nav từ web (`StartNav` / `StopNav`, ADR-0094) & `arrivedPose` (ADR-0095).**
  - `robot nav-control start|stop|status`: `start` chạy `robot nav --fleet` trong process group riêng. Bridge chờ tối đa
    `startTimeoutSec` của lệnh (`FleetCommands:NavStartTimeout`, mặc định 240 s) để `controller_server` và `amcl` active, **không chờ
    vị trí** (`planner_server` chỉ active sau khi đặt vị trí ban đầu), báo `TERMINAL ARRIVED` (`{ navActive: true }`) hoặc `FAILED` (`NAV_LAUNCH_FAILED` / `NAV_TIMEOUT`
    kèm 20 dòng log cuối); `stop` gửi `SIGINT` cho process group và báo `ARRIVED` (`{ navActive: false }`); `status` kiểm tra
    tiến trình thực tế.
  - `nav-transition.lock`: trong khi `StartNav`/`StopNav` đang chạy, `fleet_bridge` giữ khóa `nav-transition.lock` để bộ giám sát
    `fleet_service` không kill/restart `fleet_bridge` (khi đổi giữa chế độ telemetry và commands) trước khi kết quả `TERMINAL`
    được gửi xong về `/results`. Khóa này có TTL tối đa cứng **90 s cộng thời gian chờ Nav2**
    (330 s với mặc định): nếu quá hạn, bộ giám sát `fleet_service` tự động xóa khóa
    để tránh việc khởi động nav bị treo làm kẹt `fleet_bridge`.
  - Xả lệnh trước khi khởi động lại (ADR-0094 cập nhật 2026-12-20): trước khi dừng bridge để đổi chế độ hoặc áp cấu hình mới,
    `fleet_service` ghi `fleet-bridge-drain.json` (`{pid}`) trong thư mục state và chờ tối đa `SCT_FLEET_DRAIN_SEC` (12 s) để bridge
    trả lời bằng `fleet-bridge-drained.json`: bridge ngừng poll (kết quả vẫn gửi), không còn lần poll nào đang dở. Nếu trong lúc đó
    bridge vừa nhận lệnh (`nav-transition.lock`, đang quét) thì rút yêu cầu, bridge poll tiếp và việc khởi động lại chờ tới khi rảnh.
    Bridge cũ không trả lời thì vẫn bị dừng sau thời gian chờ.
  - Bridge đang tắt (ADR-0094 cập nhật 2026-12-20): `destroy_node` ngừng nhận lệnh **trước tiên**. Lệnh mà một lần poll đang dở
    trả về sau đó bị bỏ nguyên, không chạy, không báo. Backend giao lại `StartNav`/`StopNav` cho stream của bridge mới; bridge mới
    chạy `nav-control` (trả `NAV_STATE` ngay nếu Nav2 đã bật hoặc đã tắt) và báo kết quả. Trước đây lệnh `StartNav` bấm đúng lúc
    bridge khởi động lại sau khi nạp bản đồ làm web hiện "Đang bật..." suốt 330 s và chặn đặt vị trí ban đầu.
  - `navActive`: trường telemetry trong Fleet Sync v1 phản ánh trạng thái thực của tiến trình launcher + Nav2 lifecycle active
    (không bao giờ dùng cờ nhớ). `StartMapping` luôn đặt lại `navActive = false`.
  - `arrivedPose`: mọi kết quả `GoTo` `TERMINAL ARRIVED` (ADR-0095) đều đính kèm `arrivedPose { x, y, yawDeg, frameId, mapVersionId }`.
  - *Lái khi quét:* ở terminal SSH riêng chạy `robot teleop` (= `ros2 run teleop_twist_keyboard
    teleop_twist_keyboard --ros-args -r cmd_vel:=/<ROBOT_ID>/cmd_vel_manual`, tốc độ giới hạn bởi `TELEOP_SPEED`/
    `TELEOP_TURN`); `robot stop` là phím dừng phần mềm, nút E-stop vẫn là dừng thật. Lái chậm, khép vòng.
  - *Thư mục quét:* `mapping_scan_dir` (mặc định `~/.config/campustour/scans/`, cạnh `maps/` của LoadMap); mỗi lần
    quét để lại `<areaKey>-<yyyymmdd-hhmm>.yaml`, `.pgm`, `.zip` (trùng phút thì thêm `-2`, `-3`). Bridge không tự xóa:
    dọn tay các lần quét cũ đã tải lên, ví dụ `find ~/.config/campustour/scans -type f -mtime +30 -delete`
    (giữ lại lần quét lỗi đến khi nhóm xem xong).
- **Đặt vị trí ban đầu từ web (ADR-0100).** Sau khi bật nav trên web, Technical Staff bấm “Đặt vị trí ban đầu” trong
  Kiểm tra triển khai rồi click-kéo trên ảnh map tới vị trí và hướng robot đang đứng. Backend gửi `SetInitialPose` qua
  cùng poll/results như StartNav; bridge nhận ở cả telemetry-only và commands mode, publish một lần lên `initialpose`
  với frame `map`, rồi đợi tối đa 5 giây cho `/amcl_pose` mới hơn dấu thời gian publish. Kết quả `ARRIVED` kèm pose AMCL
  thực; nếu Nav2/AMCL không hoạt động báo `NAV_OFF`, nếu không có cập nhật báo `NO_AMCL_UPDATE`. Pose sau đó vẫn được
  gửi qua Fleet Sync như telemetry bình thường. RViz `2D Pose Estimate` qua `robot viewer` còn là phương án dự phòng
  khi công cụ web hoặc lệnh Fleet không dùng được.
- **Chưa có bản đồ (MiniPC mới, mục 10).** `fleet-sync.env` chỉ có 3 dòng danh tính (URL, RobotCode, tệp khóa) là đủ:
  `FLEET_ROBOT_MAP_KEY`/`FLEET_ROBOT_FRAME_ID` không bắt buộc (có thì phải đủ cả hai), gói bản đồ cũng vậy. Launcher
  không truyền `map_key`/`frame_id` cho bridge; bridge vào AWAITING_MAP ngay từ đầu, ghi
  `No map configured; waiting for LoadMap command.`, không gửi telemetry, vẫn poll lệnh. Gán bản đồ trên web thì bridge
  nhận `LoadMap`, nạp, ghi thêm bốn dòng map vào `fleet-sync.env`; `ConfigWatch` chạy lại bridge trên bản đồ đó và
  telemetry bắt đầu. Unload bản đồ đưa bridge về đúng trạng thái này. `robot nav` từ chối khi `MAP=` rỗng, và
  `robot nav --fleet` từ chối khi `fleet-sync.env` chưa có MapKey (Nav2 chỉ chạy trên bản đồ được gán), trừ lần
  `robot nav-control restart` do LoadMap gọi (`SCT_NAV_FOR_LOAD_MAP=1`): lần đó chạy trước khi bridge ghi MapKey.
- **Tự nạp cấu hình (05/12).** Bridge chỉ đọc `fleet-sync.env` và tệp khóa lúc khởi động, nên vòng giám sát so
  `mtime_ns` và kích thước của `fleet-sync.env`, tệp khóa và gói bản đồ. Đổi và đứng yên 2 giây: cấu hình mới hợp lệ
  thì dừng bridge rồi chạy lại ngay (không tính là lần restart lỗi, vẫn qua cổng NTP); không hợp lệ thì giữ bridge
  cũ và ghi lý do; đang chờ backoff thì thử lại ngay. `fleet-service.json` ghi `config_change`.
  `robot fleet setup` (chạy `setup_fleet_sync.py` của release launcher đã cài; chỉ hỏi RobotCode và khóa; URL mặc định, đổi bằng `--url`; không probe) chờ tối đa 45 giây
  dòng Fleet Sync mới trong file đó và in kết quả. Dịch vụ không chạy thì script chỉ nhắc `robot fleet start`.
- **Đợi NTP.** Trước mỗi lần chạy bridge, bộ giám sát chạy `check_fleet_time_sync.py`. FAIL thì không chạy bridge,
  ghi `waiting for NTP: <lý do>` vào `fleet-service.json` (`why`, `ntp`) và journal (một dòng mỗi khi lý do đổi,
  `NTP check passed` khi qua), rồi **tự kiểm lại sau 30 giây** (`SCT_FLEET_NTP_RETRY`), không cần đổi cấu hình.
  Sự cố 08/12/2026: cổng cũ từ chối đồng hồ đã đồng bộ (gói timesyncd quá 1800 s khi poll ở mức tối đa 34 phút 8 giây,
  và gói `Ignored=yes`); bộ giám sát lúc đó kiểm lại mỗi 15 giây và chỉ qua khi gói NTP kế tiếp tới. Cổng nay coi là
  đạt khi `NTPSynchronized=yes`, có ít nhất một gói, offset ≤ 2 s, root distance ≤ 1 s, bất kể `Ignored`; tuổi gói được
  tới hai lần `PollIntervalMaxUSec` (`robot/docs/fleet-bridge.md`).
- **Online ≠ nhận lệnh.** Chế độ commands bật **đúng lúc cổng an toàn ADR-0049 có mặt**
  (`robot nav --fleet`) và tắt khi phiên đó kết thúc. `robot nav` thường, `robot manual`,
  `robot map`, `run_route.sh` thì bridge chỉ gửi telemetry, nên không có hai bên cùng gửi goal.
  Kể cả ở chế độ commands, web vẫn cần robot đã định vị, sẵn sàng di chuyển và được "Cho phép
  điều phối" mới bắt đầu Tour được.
- **Đổi chế độ = chạy lại bridge** (khoảng 3 s, stream mới). Việc này chỉ xảy ra lúc nav bắt đầu
  hoặc kết thúc, khi chưa có chặng nào đang chạy.
- **Khởi động lại.** Bridge thoát thì backoff 5 s, nhân đôi tới 300 s; chạy được >60 s thì về
  lại 5 s. Mã 2 (cấu hình) chờ thẳng 300 s. Bộ giám sát chết thì systemd chạy lại
  (`Restart=always`); `KillMode=mixed` dọn luôn bridge con. Bridge mang dấu dịch vụ mà sống sót
  (bộ giám sát bị kill ngoài systemd) thì bộ giám sát kế tiếp dừng nó. Bridge chạy tay (không dấu)
  thì chỉ được **đợi**, không bị dừng.
- **User unit, không phải system unit.** Bật/tắt/xem log không cần sudo. Bù lại cần linger để
  chạy từ lúc boot mà không cần đăng nhập.

Không làm: không sửa `fleet_bridge`, không đổi giao thức, không thêm cơ chế thử lại thứ hai
(bridge đã tự thử lại backend).

## 3. Lệnh

| Lệnh | Việc |
|---|---|
| `robot fleet status` | Trạng thái unit, linger, bộ giám sát, chế độ hiện tại và lý do, kết nối backend gần nhất, số lần chạy lại, thư mục log |
| `robot fleet start` / `stop` / `restart` | `systemctl --user ... sct-fleet.service` |
| `robot fleet logs [-f]` | `journalctl --user -u sct-fleet.service` |
| `robot fleet [--commands]` | Như trước (chạy tay ở terminal), chỉ khi dịch vụ không chạy. Đang chạy thì bị từ chối kèm hướng dẫn |
| `robot status` | Thêm dòng `fleet` |

Khóa profile `FLEET_SERVICE_COMMANDS`: `auto` (mặc định, như trên) hoặc `off` (chỉ telemetry).

Log của bridge: `~/amr_logs/runs/<giờ>_fleet_service/ros_log` (mỗi lần dịch vụ khởi động một thư mục)
và journal của unit. Trạng thái máy đọc được: `~/.local/state/sct-robot/fleet-service.json`.

## 4. Kiểm thử

**Unit** (`robot/scripts/tests/test_robot_launcher.py`, bridge giả): chạy telemetry, chặn bridge
thứ hai và `robot fleet` tay, commands chỉ khi `nav --fleet` (không khi `nav` thường), chính
sách `off`, chạy lại khi bridge thoát, đợi NTP, đợi bridge lạ, dừng bridge sót của chính dịch
vụ, lệnh `start/stop/logs`, đọc `commands_enabled` từ `-p`, nội dung unit file, kiểm lại NTP định kỳ (mặc định 30 s)
khi không có thay đổi cấu hình. `test_check_fleet_time_sync.py` dùng mẫu `timedatectl` thật của MiniPC
(`robot/scripts/tests/fixtures/timesyncd-2026-12-08/`, gói `Ignored=yes`).

**Đầu-cuối offline** (`robot/tools/fleet_service/offline_e2e.py`): bộ giám sát thật +
`fleet_bridge` thật của runtime + backend giả trên loopback; domain 89, discovery server giả,
profile/state tạm, mã robot `amr_e2e`. Kết quả 13/11/2026 trên MiniPC, runtime `1d15f555ad`,
chạy lúc robot thật đang chạy `nav --fleet` mà không ảnh hưởng nó:

| Kịch bản | Kết quả |
|---|---|
| Online khi không có Nav2 (Fleet Sync ACK, telemetry) | PASS |
| Chẩn đoán MiniPC tới backend | PASS |
| Telemetry không hỏi lệnh | PASS |
| `robot fleet` tay bị từ chối khi dịch vụ chạy | PASS |
| Backend sập → bridge thử lại, **không** chạy lại | PASS |
| Backend sống lại → nối lại trên cùng bridge | PASS |
| `robot nav --fleet` → chế độ commands, bắt đầu hỏi lệnh | PASS |
| Hết nav → về telemetry; luôn đúng một bridge | PASS |
| Bridge bị SIGKILL → chạy lại | PASS |
| SIGTERM → dừng sạch, không sót bridge | PASS |
| `--systemd`: unit tạm, SIGKILL bộ giám sát → systemd chạy lại, vẫn một bridge | PASS |

Lần chạy đầu bắt được hai lỗi đã sửa: chạy qua `ros2 run` làm bridge mồ côi khi tiến trình trung
gian bị kill; và bridge thật của robot (domain 30) làm bộ giám sát trong phép thử đứng đợi. Đợi
là đúng; phép thử giờ dùng thư mục proc rỗng cho phần đó.

**Chưa kiểm được offline:** khởi động lại thật MiniPC (thứ tự boot, linger, mạng lên muộn) và
backend thật.

## 5. Cài lên MiniPC (cần đồng ý; chưa làm)

1. Cài launcher có tính năng này (`robot/scripts/stage-runtime <commit> --tools-only`, đổi link
   `~/.local/bin/robot`; `robot/docs/runtime-deploy.md`).
2. Tắt `robot fleet` đang chạy tay (nếu có).
3. `robot/scripts/install-fleet-service` (thêm `--dry-run` để xem trước). Script copy unit,
   `daemon-reload`, `enable --now`, rồi in lệnh linger nếu chưa bật.
4. Một lần: `sudo loginctl enable-linger sativa`.
5. Kiểm: `robot fleet status` cho thấy `connected`; web hiện robot online khi Nav2 chưa chạy.
6. Kiểm boot: `sudo reboot`, **không SSH**, mở web: robot online trong khoảng 1–2 phút. Sau đó SSH
   vào chạy `robot fleet status`.
7. Kiểm mạng: tắt Wi-Fi 1 phút rồi bật lại: `robot fleet status` từ `retrying` về `connected`,
   số lần chạy lại không tăng.
8. Kiểm luồng web: `robot nav --fleet` → `robot fleet status` cho thấy `commands`; Tour chạy;
   Ctrl+C nav → `telemetry`.

Gỡ: `robot/scripts/install-fleet-service --uninstall`; linger để nguyên cũng không sao.
`~/amr_logs/routes/run_route.sh` (script cục bộ) đang từ chối khi thấy **bất kỳ** fleet_bridge
nào. Khi cài dịch vụ, cần sửa nó để chỉ từ chối bridge đang nhận lệnh.
