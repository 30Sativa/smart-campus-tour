# quest-stream: Meta Quest 3 → miniPC (NUC) → MediaMTX → WebRTC → trang tour

Phát hình trực tiếp từ kính Meta Quest 3 (cắm USB vào miniPC robot) lên web
Smart Campus Tour qua **WebRTC**, độ trễ dưới 1 giây, không cần VLC, không ghi
file.

```
Quest 3 ──USB──▶ adb exec-out screenrecord (H.264 stereo, stdout)
                   │  pipe, không ghi file
                   ▼
                 server.py → FFmpeg: MẮT TRÁI → khung 16:9 ở giữa → 1280x720 @ 30 fps
                            → H.264 constrained baseline, không B-frame, keyframe mỗi 1 s
                   │  RTSP (TCP, chỉ trong máy) rtsp://127.0.0.1:8554/quest
                   ▼
                 MediaMTX  ──WebRTC (WHEP)──▶ trình duyệt  http://<IP_NUC>:8889/quest/whep
                           ──HLS (dự phòng)──▶ http://<IP_NUC>:8888/quest
                   ▼
                 web: /tour/* và preview của staff (RTCPeerConnection, tự kết nối lại)
```

Hai dịch vụ chạy trên NUC:

- **`server.py`** (Python 3, thư viện chuẩn): giám sát ADB + FFmpeg, tự khởi
  động lại có back-off khi rút cáp, kính ngủ, FFmpeg chết hoặc MediaMTX khởi
  động lại; có `/status`, `/device` và `/health` ở cổng 8080.
- **MediaMTX** (một file chạy, không cần cài thêm gì): nhận luồng RTSP rồi
  phát cho trình duyệt qua WebRTC. Không mã hoá lại, nên gần như không tốn CPU.

| Đường dẫn | Nội dung |
|---|---|
| `server.py` | supervisor ADB → FFmpeg → publish RTSP + HTTP `/status`, `/device` |
| `scripts/install-mediamtx.sh` | tải và cài MediaMTX (hoặc từ file .tar.gz đã tải sẵn) |
| `scripts/install-services.sh` | cài 2 dịch vụ systemd `mediamtx` + `quest-stream`, mở firewall |
| `scripts/check-quest.sh` | kiểm tra adb, ffmpeg, MediaMTX, cổng WebRTC, kính |
| `scripts/start-stream.sh` / `stop-stream.sh` | chạy/dừng `server.py` bằng tay (không qua systemd) |
| `scripts/measure.sh` | đo độ phân giải, fps, bitrate, số người xem, CPU, RAM |
| `relay/install-relay.sh` | cài relay MediaMTX công khai trên EC2 (mục "Phát ra Internet") |
| `scripts/install-relay-push.sh`, `scripts/relay-push.sh` | NUC đẩy luồng lên relay (dịch vụ `quest-relay-push`) |
| `quest-stream.env.example` | tham số của `server.py` (copy thành `quest-stream.env`) |
| `mediamtx.env.example` | tham số MediaMTX (copy thành `mediamtx.env`) |
| `systemd/*.service` | mẫu dịch vụ (được `install-services.sh` điền đường dẫn) |
| `tests/` | unit test + `fake_adb.py` (kính giả lập) + MediaMTX giả |

---

## Hướng dẫn từng bước

Mọi lệnh dưới đây gõ **trên NUC (Ubuntu)**, không phải trên máy Windows.

### Bước 1. Chuẩn bị kính Quest 3 (làm một lần)

1. Bật **Developer Mode**: app Meta Horizon trên điện thoại → Menu → Devices
   → chọn Quest 3 → Headset settings → Developer Mode → bật. (Nếu app yêu cầu,
   tạo "organization" developer miễn phí tại developers.meta.com.)
2. Khởi động lại kính.

### Bước 2. Lấy code và cài phần mềm trên NUC (làm một lần)

```bash
sudo apt update
sudo apt install -y adb ffmpeg python3 git curl

cd ~
git clone <URL repo smart-campus-tour>        # lần sau: cd ~/smart-campus-tour && git pull
cd ~/smart-campus-tour/robot/quest-stream     # MỌI LỆNH scripts/... CHẠY TỪ THƯ MỤC NÀY
chmod +x scripts/*.sh server.py
```

> Lỗi `scripts/check-quest.sh: No such file or directory` nghĩa là bạn chưa
> đứng trong thư mục `robot/quest-stream` (gõ `pwd` để xem), hoặc code trên NUC
> chưa có thư mục này (`git pull`, hoặc copy thư mục từ máy Windows sang).

Cài MediaMTX:

```bash
scripts/install-mediamtx.sh
```

NUC không vào được GitHub? Trên máy khác tải file
`mediamtx_vX.Y.Z_linux_amd64.tar.gz` ở
https://github.com/bluenviron/mediamtx/releases, chép sang NUC (USB/scp) rồi:

```bash
scripts/install-mediamtx.sh ~/Downloads/mediamtx_vX.Y.Z_linux_amd64.tar.gz
```

### Bước 3. Cắm kính và cho phép USB debugging

1. Dùng cáp **USB-C có truyền dữ liệu**, cắm thẳng vào NUC (tránh hub).
2. Đeo kính → hộp thoại **"Allow USB debugging?"** → tích **Always allow from
   this computer** → **Allow**.
3. Kiểm tra:

```bash
adb devices -l
```

Đúng là trạng thái `device`:

```
List of devices attached
2G0YC5ZG1234   device usb:1-2 product:eureka model:Quest_3 device:eureka transport_id:1
```

| Thấy gì | Làm gì |
|---|---|
| danh sách trống | kiểm tra cáp, bật kính, Developer Mode; thử cổng USB khác |
| `unauthorized` | đeo kính và bấm Allow |
| `offline` | rút/cắm lại cáp, hoặc `adb kill-server && adb start-server` |
| `no permissions (user in plugdev group…)` | `sudo usermod -aG plugdev $USER`, đăng xuất/đăng nhập lại; hoặc `sudo apt install android-sdk-platform-tools-common` |

Thử quay 3 giây để chắc kính cho `screenrecord`:

```bash
adb exec-out screenrecord --output-format=h264 --time-limit 3 - > /tmp/t.h264
ffprobe -v error -show_entries stream=width,height -of csv=p=0 /tmp/t.h264
```

Phải in ra kích thước (ví dụ `3664,1920`). File rỗng = kính đang ngủ (màn
hình tắt khi không đeo): đeo kính, hoặc đặt `QUEST_KEEP_AWAKE=1` (bước 5).

### Bước 4. Cài dịch vụ và chạy

```bash
scripts/install-services.sh     # tạo mediamtx.env, quest-stream.env, cài + bật 2 dịch vụ, mở ufw
scripts/check-quest.sh          # phải in READY
curl -s localhost:8080/status   # "state": "live" là đang phát
```

`install-services.sh` in ra địa chỉ WebRTC, ví dụ
`http://10.80.192.207:8889/quest/whep`. Kiểm tra nhanh từ **một máy khác trong
LAN**: mở `http://10.80.192.207:8889/quest` trong Chrome → trang của MediaMTX
hiện hình từ kính. Được bước này thì phía NUC đã xong.

Log:

```bash
journalctl -u quest-stream -u mediamtx -f
tail -f logs/quest-stream.log          # sự kiện: QUEST_CONNECTED, STREAM_STARTED, ...
```

Dừng / chạy lại: `sudo systemctl stop quest-stream mediamtx`,
`sudo systemctl restart mediamtx quest-stream`. Gỡ: `scripts/install-services.sh --remove`.

Chạy tay không qua systemd (để thử): `/usr/local/bin/mediamtx /usr/local/etc/mediamtx.yml`
ở một terminal (nhớ `set -a; . ./mediamtx.env; set +a` trước), rồi
`scripts/start-stream.sh` / `scripts/stop-stream.sh`.

### Bước 5. Cấu hình (tuỳ chọn)

`quest-stream.env` (sau khi sửa: `sudo systemctl restart quest-stream`). Mặc
định đã đúng yêu cầu: mắt trái, 1280x720, 30 fps, H.264 4 Mbit/s.

- `QUEST_CROP_KEEP=0.80`: giữ 80 % chiều rộng một mắt. Giảm (0.7) nếu còn viền
  đen/méo ống kính; tăng (0.9) nếu muốn rộng hơn.
- `QUEST_CROP_OFFSET_X / _Y`: dịch khung nếu tâm ảnh bị lệch.
- `QUEST_KEEP_AWAKE=1`: tắt cảm biến tiệm cận để kính không ngủ khi không ai đeo.
- `QUEST_ENCODER=copy` (cần `QUEST_CAPTURE=scrcpy`): kính tự mã hoá luồng cuối, NUC
  chỉ đóng gói lại. Nhẹ nhất; xem mục "Kính tự mã hoá".
- `QUEST_ENCODER=h264_vaapi` và/hoặc `QUEST_HWDEC=vaapi`: dùng GPU Intel nếu CPU
  quá tải (`sudo apt install intel-media-va-driver-non-free vainfo`, user thuộc nhóm `render`).
- `QUEST_CAPTURE_SIZE=2560x1344`: kính gửi hình nhỏ hơn, NUC giải mã nhẹ hơn.
- `QUEST_KEYFRAME_INTERVAL=1`: người xem mới thấy hình sau tối đa 1 s.

`mediamtx.env` (sau khi sửa: `sudo systemctl restart mediamtx`):

- `MTX_WEBRTCADDITIONALHOSTS=<IP_NUC>` (bỏ dấu `#`): chỉ cần khi trình duyệt không kết nối
  được dù trang `:8889/quest` mở được (NUC có nhiều card mạng / Docker).
- Cổng: 8889/tcp (WHEP), **8189/udp (hình)**, 8888/tcp (HLS), 8554 RTSP chỉ nghe
  trên `127.0.0.1` nên máy khác không đẩy video lạ vào được.

### Bước 6. Đưa hình lên trang tour học sinh

Trên máy chạy web (máy Windows), thư mục `web/`, file `web/.env.local`
(thay IP bằng IP thật của NUC):

```
VITE_QUEST_WHEP_URL=http://10.80.192.207:8889/quest/whep
```

(`VITE_QUEST_STREAM_URL=...m3u8` của bản HLS cũ không còn dùng.) **Chỉ dùng khi
chạy dev** (`npm run dev`): bản build production không đọc biến này (ADR-0055), trang
deploy lấy địa chỉ relay kèm token từ API. Biến `VITE_*` chỉ đọc lúc khởi động, sửa
xong phải chạy lại:

```bash
npm install
npm run dev -- --host
```

Mở `http://localhost:5173/tour/tour-101` → mã đoàn `LHP2026`, họ tên `Nguyễn Văn An`,
lớp `12A1` → **Vào buổi tham quan** → khung video lớn hiện hình từ kính. Staff
thấy cùng hình ở "Preview nguồn hình" (tài khoản mock `staff/staff`). Không đặt
`VITE_QUEST_WHEP_URL` thì web giữ nguồn video cũ.

| Trên khung video | Nghĩa |
|---|---|
| "Trực tiếp" + hình chạy | đang phát |
| "Đang kết nối" | đang bắt tay WebRTC / chờ khung hình đầu, hoặc hình bị đứng > 6 s và đang nối lại |
| "Mất tín hiệu" | MediaMTX chưa có luồng (kính rút cáp/ngủ, `quest-stream` dừng) hoặc không tới được NUC. Web tự thử lại sau 2 s, 4 s, 8 s rồi 10 s một lần; có nút "Thử lại ngay" |
| "Trình duyệt không phát được hình trực tiếp (WebRTC)" | trình duyệt không có WebRTC/H.264: dùng Chrome, Edge, Firefox, Safari bản mới |

**HTTPS:** trang web deploy trên Vercel là `https://`, trình duyệt chặn gọi
`http://10.80…` (mixed content). Demo bằng `npm run dev` trong LAN, hoặc đưa
MediaMTX ra sau HTTPS (MediaMTX tự bật `webrtcEncryption` với chứng chỉ, hoặc
reverse proxy Caddy/nginx cho cổng 8889; UDP 8189 vẫn đi thẳng).

---


### `/device`: kính cho Staff Dashboard

`GET http://<IP_NUC>:8080/device` trả về **tình trạng kính** (tách riêng với
luồng hình) để khu "Giám sát thiết bị" trên trang Staff hiển thị. Một luồng
riêng chạy mỗi `QUEST_DEVICE_POLL` giây (mặc định 5): `adb devices -l` rồi, nếu
kính sẵn sàng, `adb shell dumpsys battery`. Chỉ đọc, không đụng tới
screenrecord/FFmpeg/MediaMTX.

```json
{
  "connection": "connected",          // connected | unauthorized | offline | not_found | adb_error | unknown
  "reason": "",
  "serial": "2G0YC5ZG123", "model": "Quest 3",
  "battery": { "level": 54, "charging": true, "plugged": "USB", "status": "charging" },
  "batteryError": null,
  "checkedAt": 1791800000.123,        // lần đọc kính gần nhất (epoch s)
  "stream": "live",                   // live | connecting | lost (từ /status)
  "streamState": "live", "streamReason": "STREAM_STARTED",
  "pollSeconds": 5, "now": 1791800001.456
}
```

Phía web: đặt `VITE_QUEST_STATUS_URL=http://<IP_NUC>:8080/device` trong `web/.env.local`.

## Giảm độ trễ: lấy hình bằng scrcpy

Đo trên NUC7PJYH + Quest 3 thật (2026-11-09): `screenrecord` trễ khoảng **5–6 s**
dù FFmpeg giữ được `speed` 1x. Kính gửi cả hai mắt ở tần số màn hình và tự giữ
đệm; NUC phải giải mã từng khung. `QUEST_CAPTURE=scrcpy` đẩy `scrcpy-server`
lên kính và nhận H.264 thô **chỉ của một mắt**, tối đa `QUEST_FPS` khung/giây,
cạnh dài tối đa 1600 px. Phần sau (FFmpeg, MediaMTX, web) không đổi.
Không cần cài scrcpy hay module `v4l2loopback`.

```bash
bash scripts/install-scrcpy-server.sh                  # tải bin/scrcpy-server (một lần)
sed -i '/^QUEST_CAPTURE=/d' quest-stream.env && echo 'QUEST_CAPTURE=scrcpy' >> quest-stream.env
sudo systemctl restart quest-stream
tail -f logs/adb.log logs/quest-stream.log             # thấy SCRCPY_START rồi STREAM_STARTED
```

| Thấy gì | Làm gì |
|---|---|
| `SCRCPY_ERROR ... is missing` | chạy `install-scrcpy-server.sh` |
| `SCRCPY_ERROR scrcpy-server did not start` | xem dòng ngay trên trong `logs/adb.log`; thử bản khác: `install-scrcpy-server.sh v3.3.1` |
| Hình lệch mắt / còn hai mắt | đặt `QUEST_SCRCPY_CROP=W:H:X:Y` (xem `adb shell wm size`, lấy nửa trái `W/2:H:0:0`) |
| Hình bị nghiêng | `QUEST_SCRCPY_ANGLE=<độ>` (xoay theo chiều kim đồng hồ, số âm là ngược lại; xoay ngay trên kính, không tốn CPU NUC). Thử từng 5° |
| Muốn quay lại cách cũ | `QUEST_CAPTURE=screenrecord`, restart |

**Với scrcpy, để trống `QUEST_HWDEC`.** Đo trên NUC7PJYH (10 s hình từ kính, một
mắt 1496x1600): giải mã bằng CPU 162 fps, giải mã VAAPI chỉ 7.7 fps (chậm hơn
thời gian thực, hình dồn lại, trễ tăng dần tới cả phút). Cả chuỗi CPU (giải mã,
cắt, scale, libx264 ultrafast) đạt 43 fps, đủ cho `QUEST_FPS=30`.

## Kính tự mã hoá: NUC không giải mã, không mã hoá lại (`QUEST_ENCODER=copy`)

Đo 25/11/2026 trên NUC7PJYH khi robot chạy Nav2: FFmpeg của chuỗi scrcpy (giải mã
1496x1600 khoảng 14 Mbit/s, cắt, scale, libx264 ultrafast 1 Mbit/s) chiếm khoảng
**90 % một nhân**, cộng với Nav2 và fleet_bridge làm load lên 12–17 trên 4 nhân,
controller trễ chu kỳ 10 Hz. Với `QUEST_ENCODER=copy`, encoder phần cứng của kính
làm ra luồng cuối cùng:

- scrcpy-server cắt sẵn khung 16:9 (đã xoay `QUEST_SCRCPY_ANGLE`), thu về
  `QUEST_OUTPUT_WIDTH`x`QUEST_OUTPUT_HEIGHT`, tối đa `QUEST_FPS` khung/giây;
- H.264 Baseline (không B-frame) ở `QUEST_VIDEO_BITRATE`, keyframe mỗi
  `QUEST_KEYFRAME_INTERVAL` giây. scrcpy mặc định 10 s và khai encoder 60 fps; encoder
  của kính đếm khoảng keyframe theo số khung của con số đó, nên server.py khai thêm
  `frame-rate` bằng `QUEST_FPS` (đo 25/11: không khai thì 0.5 s thành 1 s, 10 s thành 20 s);
- FFmpeg trên NUC chỉ đóng gói lại sang RTSP (`-c:v copy`), và chèn SPS/PPS trước
  mỗi keyframe. Encoder Android chỉ gửi SPS/PPS một lần lúc đầu, và FFmpeg bỏ
  các khung đọc lúc dò luồng (`-fflags nobuffer`), nên thiếu bước này người xem
  vào sau không giải mã được.

```bash
# quest-stream.env, cần QUEST_CAPTURE=scrcpy
sed -i '/^QUEST_ENCODER=/d' quest-stream.env && echo 'QUEST_ENCODER=copy' >> quest-stream.env
sudo systemctl restart quest-stream
grep SCRCPY_START logs/adb.log | tail -1
# ... encoder=copy video_bit_rate=1000000 max_fps=30 max_size=1280 crop=1808:1017:128:596 angle=20
#     video_codec_options=profile:int=1,i-frame-interval:float=0.5,frame-rate:float=30
```

Đo 25/11/2026 trên NUC7PJYH với Quest 3 thật, stack robot tắt (live = luồng thật qua
MediaMTX và relay; bench = mẫu ghi từ kính, `~/amr_logs/tools_quest/bench_encoders.py`):

| | libx264 (cũ) | `copy` |
|---|---|---|
| FFmpeg trên NUC (% một nhân) | 83.4 live, 90.2 bench | 0.8 live, 0.6 bench |
| Cả chuỗi Quest: FFmpeg, adb, server.py, relay, MediaMTX | khoảng 90 | khoảng 10 |
| Kính gửi NUC | 12.9 Mbit/s, 1494x1600 High | 1.24 Mbit/s, 1280x720 Baseline 3.1 |
| Keyframe | 20 s | 0.50 s |
| Từ lúc FFmpeg mở tới khung đầu ra | khoảng 20 s | khoảng 2 s |

Bản cũ khởi động chậm vì `-fflags nobuffer` bỏ keyframe đầu (lúc dò luồng) và keyframe kế
tiếp của kính tới sau 20 s. Bitrate thật cao hơn mục tiêu khoảng 25 % (encoder kính, VBR).
Độ trễ kính → web chưa đo.

Khung giống bản libx264: `QUEST_CROP_KEEP` chiều rộng một mắt, tỉ lệ đầu ra, ở giữa
(+ `QUEST_CROP_OFFSET_X/Y`), làm tròn xuống bội của 16x9 để ra đúng 1280x720;
`QUEST_SCRCPY_CROP` (nếu đặt) vẫn là vùng một mắt, khung được cắt trong đó.
scrcpy cắt trước rồi mới xoay, nhưng crop của nó chỉ đặt cửa sổ lấy mẫu; phép xoay
lấy mẫu trên cả màn hình nên hình không bị viền đen, miễn là khung nghiêng còn nằm
trong mắt (0.88 và 20°: còn cách mép mắt 9 px; tăng góc hoặc `QUEST_CROP_KEEP` thì
góc hình có thể đen, như bản cũ).

Khác bản libx264:

- Không dùng `QUEST_VIDEO_MAXRATE/BUFSIZE`, `QUEST_CAPTURE_BITRATE`,
  `QUEST_SCRCPY_MAX_SIZE`. Encoder Android chỉ giữ bitrate trung bình; muốn bitrate
  đều hơn: `QUEST_SCRCPY_CODEC_OPTIONS=bitrate-mode:int=2` (CBR).
- Số khung/giây theo nội dung, tối đa `QUEST_FPS` (không nhân bản khung như filter
  `fps`); `measure.sh` không có `drop`/`dup`.
- Kính không phóng to: khung nhỏ hơn đầu ra (`QUEST_CROP_KEEP` rất nhỏ) thì hình
  nhỏ hơn 1280x720.

Kiểm tra trên NUC khi đang phát:

```bash
# kích thước, profile (phải là Baseline hoặc Constrained Baseline)
timeout 15 ffprobe -v error -rtsp_transport tcp -select_streams v:0 \
  -show_entries stream=width,height,profile,has_b_frames -of default=nw=1 rtsp://127.0.0.1:8554/quest
# keyframe: một dòng "K" mỗi QUEST_KEYFRAME_INTERVAL giây
timeout 15 ffprobe -v error -rtsp_transport tcp -select_streams v:0 -read_intervals %+6 \
  -show_entries packet=pts_time,flags -of csv=p=0 rtsp://127.0.0.1:8554/quest | grep K
top -b -n 3 -d 5 | grep -E 'ffmpeg|python3'   # ffmpeg vài % thay vì ~90 %
```

| Thấy gì | Làm gì |
|---|---|
| `SCRCPY_ERROR scrcpy-server did not start`, `adb.log` có `Capture/encoding error` | encoder của kính không nhận profile Baseline: thử `QUEST_SCRCPY_CODEC_OPTIONS=profile:int=65536` (Constrained Baseline), hoặc quay lại libx264 |
| Khoảng cách các dòng `K` vẫn khoảng 10 s | kính bỏ qua `i-frame-interval`: người xem mới chờ tới 10 s; quay lại libx264 |
| `profile` là High/Main | kính bỏ qua `profile`: Chrome/Edge/Safari vẫn xem được, Firefox (OpenH264) có thể không; quay lại libx264 nếu cần Firefox |
| Quay lại cách cũ | `QUEST_ENCODER=libx264`, `sudo systemctl restart quest-stream` |

## Xử lý khi hỏng

Hành vi tự động:

| Sự cố | Hành vi |
|---|---|
| Kính chưa cắm / rút cáp | `QUEST_NOT_CONNECTED`, dừng FFmpeg (MediaMTX báo "không có luồng", web hiện "Mất tín hiệu"); dò lại mỗi 2 → 10 s |
| Cắm lại | `QUEST_CONNECTED` → `STREAM_STARTED` (≤ 10 s); web tự nối lại |
| `screenrecord` hết 180 s (giới hạn Android) | mở phiên mới ngay, FFmpeg **không** khởi động lại, người xem không bị ngắt |
| Kính ngủ / không có khung hình 10 s | `STREAM_STALLED`, khởi động lại pipeline, chờ tăng dần tới 30 s |
| MediaMTX chưa chạy / đang khởi động lại | `MEDIAMTX_ERROR`, không mở ADB, thử lại mỗi 3 s; FFmpeg đang chạy mà mất kết nối → `FFMPEG_ERROR`, chạy lại sau 2 → 10 s |
| FFmpeg chết | `FFMPEG_ERROR`, chạy lại sau 2 s, 4 s … tối đa 10 s |
| `adb` không có / treo | `ADB_ERROR`, thử lại mỗi 15 s |
| Lỗi trên chính NUC khi mở phiên (đĩa đầy, thư mục `logs/` không ghi được…) | `/status` = `error`, `DISK_FULL: …` hoặc `LOCAL_ERROR: …` (ghi log một lần mỗi lý do), thử lại sau 5 → 30 s; sửa xong nguyên nhân thì tự lên hình, không cần restart |
| Mạng chập chờn phía người xem | Trình duyệt giữ đệm phát 200 ms (`jitterBufferTarget`, Chrome/Edge; trình duyệt khác giữ mặc định) để hình đều hơn và gói mất kịp gửi lại. WebRTC tự phục hồi trong 4 s; quá thì web nối lại. Hình đứng > 6 s cũng nối lại |

| Triệu chứng | Nguyên nhân thường gặp |
|---|---|
| `/status` = `error`, `MEDIAMTX_ERROR` | `sudo systemctl status mediamtx`; `journalctl -u mediamtx -n 50` |
| `/status` = `offline` | xem `reason`: chưa cắm, `unauthorized`, `offline` (bảng ở bước 3) |
| `/status` = `error`, `DISK_FULL` | ổ NUC đầy (`df -h /`): dọn `journalctl --vacuum-size=200M`, `apt clean`, nén bag cũ trong `~/amr_logs/runs/` vào `~/amr_logs/archive/` hoặc chép sang máy khác (`robot/docs/logging.md`) |
| `/status` = `connecting`, log `STREAM_STALLED` | kính tắt màn hình: đeo kính hoặc `QUEST_KEEP_AWAKE=1` |
| `/status` = `live`, nhưng `:8889/quest` không có hình (xoay mãi) | **UDP 8189 bị chặn**: `sudo ufw allow 8189/udp`; NUC nhiều card mạng → đặt `MTX_WEBRTCADDITIONALHOSTS` |
| `:8889/quest` có hình, web dev vẫn "Mất tín hiệu" | sai `VITE_QUEST_WHEP_URL` (phải có `/quest/whep`), quên chạy lại `npm run dev`, hoặc trang HTTPS gọi HTTP. Xem Console (F12) |
| Hình giật, `speed` < 1.0 trong `measure.sh` | CPU NUC không kịp: `QUEST_CAPTURE=scrcpy` + `QUEST_ENCODER=copy`, hoặc `QUEST_X264_PRESET=ultrafast`, `QUEST_CAPTURE_SIZE=2560x1344` |
| Còn viền đen/méo | giảm `QUEST_CROP_KEEP`, chỉnh `QUEST_CROP_OFFSET_X/Y` |

```bash
curl -s localhost:8080/status | python3 -m json.tool
curl -s localhost:9997/v3/paths/get/quest | python3 -m json.tool   # MediaMTX: ready, readers
tail -20 logs/ffmpeg.log          # lệnh FFmpeg đầy đủ + lỗi
tail -20 logs/adb.log
```

## Test không cần kính

```bash
python3 -m unittest discover -s tests -v
```

Gồm: bộ lọc (mắt trái, 16:9, 1280x720, 30 fps, pixel vuông), lệnh FFmpeg
(RTSP/TCP, baseline, không B-frame, GOP), phân tích `adb devices`, HTTP
`/status`, và một test end-to-end: `tests/fake_adb.py` giả lập Quest 3 →
`server.py` → một "MediaMTX giả" (FFmpeg nhận RTSP) → `ffprobe` kiểm tra
H.264 Constrained Baseline 1280x720 30 fps không B-frame; rồi tắt MediaMTX,
bật lại, rút/cắm "cáp" và kiểm tra tự phục hồi.

`QUEST_ENCODER=copy` (`PassthroughTests`, `PassthroughWithRealFfmpeg`): khung cắt
trên kính (16:9, đúng 1280x720 sau `max_size`, dịch theo góc xoay), lệnh scrcpy
(bitrate, `max_size`, `video_codec_options`), lệnh FFmpeg chỉ copy; và một FFmpeg
thật đẩy H.264 320x180 chỉ có SPS/PPS ở đầu (như kính) qua RTSP: phía nhận phải có
SPS/PPS trước mọi keyframe, `-progress` phải đếm khung. Test end-to-end giải mã và
mã hoá thật: **không chạy trên robot khi stack robot đang bật** (tốn CPU).

Phía web, `npm test` chạy test của client WHEP (`whep.test.ts`,
`QuestLiveVideo.test.tsx`).

## Hiệu năng

`scripts/measure.sh` khi đang phát. Đã đo trên máy test 2 vCPU x86 (**không
phải NUC**), nguồn giả 2560x1344 @ 72 fps:

| Chỉ số | Giá trị |
|---|---|
| Đầu ra | H.264 Constrained Baseline, 1280x720, SAR 1:1, 30/1 fps, không B-frame |
| Bitrate | ~4.2 Mbit/s (mục tiêu 4, trần 6) |
| CPU FFmpeg | ~50 % một core (giải mã 2560x1344 + mã hoá 720p) |
| RAM | FFmpeg ~95 MB |
| MediaMTX | chỉ chuyển gói, không mã hoá lại (chưa đo trên NUC) |
| Độ trễ kính → web | **ước tính 0.3–0.8 s** (HLS cũ: 3–5 s). Cần đo trên phần cứng thật |

Đo độ trễ thật: mở đồng hồ bấm giờ (có mili giây) trong kính, đặt màn hình máy
xem cạnh kính, chụp ảnh cả hai; hiệu hai số là độ trễ.

NUC7PJYH (Pentium Silver J5005) yếu hơn và phải giải mã 3664x1920 từ kính: đo lại
bằng `scripts/measure.sh`; nếu `speed` < 1.0 hoặc CPU > 80 % thì làm theo mục
"Hình giật".

## Chỉ bật camera khi cần (ADR-0052)

Mặc định `quest-stream` phát liên tục khi kính được cắm. Đặt `QUEST_CONTROL_URL=auto` trong
`quest-stream.env` để NUC hỏi backend mỗi 5 giây và **chỉ quay khi có người cần hình**:

| Backend trả lời | Khi nào |
|---|---|
| `TOUR_RUNNING` | Có Tour đang `RUNNING` trên robot này (học sinh và người vận hành đang xem) |
| `STAFF_WATCHING` | Trang "Kiểm tra trước khi bắt đầu" của Staff đang mở cho robot này (gia hạn mỗi 30 s, hết hạn sau 2 phút) |
| `IDLE` | Không ai cần: NUC dừng scrcpy/FFmpeg, kính không quay, MediaMTX báo "không có luồng" |

Khi đang tắt, `/status` có `"state": "paused"`, `"reason": "CAMERA_OFF: IDLE"`; bật lại mất khoảng 20–30 s
(trang Staff mở sớm trước giờ Start là đủ). Backend không trả lời quá `QUEST_CONTROL_GRACE` (60 s):
`QUEST_CONTROL_FAILSAFE=on` (mặc định) giữ camera chạy để Tour không mất hình.

NUC dùng chính danh tính robot của Fleet Sync (`~/.config/campustour/fleet-sync.env` do
`robot fleet setup` tạo). Chưa có file đó: chạy `robot fleet setup` một lần với credential lấy từ trang
Kỹ thuật (chưa có launcher thì cài trước, `robot/docs/robot-launcher.md`), hoặc đặt `QUEST_ROBOT_CODE` + `QUEST_ROBOT_CREDENTIAL_FILE`.

```bash
sed -i '/^QUEST_CONTROL_URL=/d' quest-stream.env && echo 'QUEST_CONTROL_URL=auto' >> quest-stream.env
sudo systemctl restart quest-stream
curl -s localhost:8080/status | python3 -m json.tool | grep -A5 '"camera"'   # enabled, wanted, reason
```

**Pin kính trên web (ADR-0056).** Mỗi lần hỏi backend, NUC gửi kèm pin, trạng thái adb và hình của kính.
Trang Staff (Kiểm tra trước khi bắt đầu, Điều hành trực tiếp) hiện dòng "Kính Quest" trong panel Robot.
Cần `QUEST_CONTROL_URL=auto`; muốn báo pin mà không tắt camera theo nhu cầu thì thêm `QUEST_CAMERA_ON_DEMAND=off`.

**Đánh thức / cho kính ngủ từ web (phụ lục ADR-0056).** Dòng "Màn hình kính" trong panel Robot có nút **Đánh thức
kính** hoặc **Cho kính ngủ**. Backend gửi lệnh kèm câu trả lời của lần hỏi tiếp theo (vài giây), NUC chạy qua adb:

| Nút | Lệnh adb |
|---|---|
| Đánh thức | `input keyevent KEYCODE_WAKEUP`, rồi `am broadcast -a com.oculus.vrpowermanager.prox_close` (giữ sáng khi không ai đeo) |
| Cho ngủ | `am broadcast -a com.oculus.vrpowermanager.automation_disable`, rồi `input keyevent KEYCODE_SLEEP` |

Cho kính ngủ giữa các Tour để đỡ tụt pin khi cắm vào miniPC. Đang có Tour chạy thì backend không cho ngủ (người xem
sẽ mất hình). Không có nút tắt nguồn: kính tắt nguồn hẳn thì mất adb, web không bật lại được. Kết quả lệnh gần nhất
xem ở `curl -s localhost:8080/device` (`screen`, `lastCommand`); log có `HEADSET_COMMAND ...`.

Phía người xem (web): nút tạm dừng trên khung hình, và tự ngắt khi tab bị ẩn; mở lại tab là nối lại.

## Nhân vật MC trong kính: tới POI là thuyết minh

App Unity trên kính (`Animation3D`, script `RobotTourClient` + `PoiNarrator`) chỉ cho nhân vật nói và làm cử chỉ khi
nhận được sự kiện "robot đã tới điểm". `quest-stream` phát các sự kiện đó (file `tour_bridge.py`):

```
backend ──(trả lời camera poll mỗi 5 s: tour {step, visitId, stopId, stopName, narrationText})──▶ quest-stream
quest-stream ──GET /quest/events (HTTPS :8890, long-poll)──▶ kính: arrived → MC nói lời thuyết minh + cử chỉ
```

- `arrived`: Tour sang `OBSERVING` ở một lượt dừng mới (không bị giữ). Kèm `name` và `narration`: **đúng lời thuyết minh
  trang học sinh đang đọc** (bản đã duyệt lúc lưu phiên bản tuyến, ADR-0060).
- `departed`: robot bắt đầu chạy tới điểm kế tiếp (hoặc về điểm kết thúc): MC mời mọi người đi theo.
- `cancelled`: Tour kết thúc / bị huỷ: MC ngừng nói.

Cần `QUEST_CONTROL_URL=auto` (sự kiện đi kèm camera poll). Trong `quest-stream.env`:

```bash
QUEST_BRIDGE_PORT=8890
QUEST_BRIDGE_TOKEN=<chuỗi bí mật, điền giống ô Token của RobotTourClient>
# để trống CERT/KEY = dùng chứng chỉ MediaMTX (MTX_WEBRTCSERVERCERT/KEY trong mediamtx.env),
# trùng vân tay SHA-256 đã điền ở QuestIntercom / RobotTourClient
```

Rồi `sudo ufw allow 8890/tcp` (install-services.sh đã thêm) và `sudo systemctl restart quest-stream`. Khi kính cắm USB,
quest-stream tự chạy `adb reverse tcp:8890 tcp:8890` để app nói chuyện qua dây (`https://127.0.0.1:8890`).

Kiểm tra trên NUC:

```bash
curl -s localhost:8080/status | python3 -m json.tool | grep -A8 tourBridge   # state, currentStop, lastEvent
curl -sk -H "Authorization: Bearer <token>" "https://127.0.0.1:8890/quest/events?after=-1&wait=0"
grep TOUR_BRIDGE logs/quest-stream.log    # TOUR_BRIDGE arrived at ... / departed towards ...
```

| Thấy gì | Làm gì |
|---|---|
| `TOUR_BRIDGE off: it needs QUEST_CONTROL_URL` | đặt `QUEST_CONTROL_URL=auto` (mục "Chỉ bật camera khi cần") |
| `tourBridge.state` luôn `idle` khi Tour đang chạy | backend chưa bản mới (câu trả lời poll chưa có `tour`) |
| Unity log `Không tới được robot ... (401)` | `QUEST_BRIDGE_TOKEN` khác ô Token trong Unity |
| Unity log lỗi chứng chỉ | vân tay `Certificate Sha256` trong Unity không khớp chứng chỉ quest-stream đang dùng |
| `TOUR_BRIDGE plain HTTP` | chưa có chứng chỉ: điền `QUEST_BRIDGE_CERT/KEY` |

Độ trễ từ lúc robot tới điểm đến lúc MC nói: tối đa một chu kỳ poll (5 s).

## Phát ra Internet (trang deploy https://www.fptcampustour.cloud)

Trình duyệt ngoài Internet không tới được NUC trong LAN, và trang HTTPS không gọi
được `http://10.x`. NUC đẩy luồng 720p **một lần** lên MediaMTX trên EC2 (đang
chạy backend), EC2 phát WebRTC cho mọi học sinh:

```
NUC: MediaMTX local ──quest-relay-push (ffmpeg -c copy, SRT có mã hoá)──▶ EC2: mediamtx-relay ──hỏi quyền──▶ API
                                                                          │ WebRTC (WHEP, HTTPS :8889)
LAN vẫn xem trực tiếp từ NUC như cũ                                       ▼
                                          https://stream.fptcampustour.cloud:8889/quest/whep?token=…
```

**Ai được xem (ADR-0055).** Relay hỏi backend mỗi lần có kết nối (`authMethod: http`):
NUC được phát bằng user/mật khẩu của nó; trình duyệt chỉ được xem khi có token do backend
cấp (sống 2 phút, trang tự xin lại): học sinh có phiên còn hiệu lực của Tour đang chạy
hoặc đang ở phòng chờ trên đúng robot này, hoặc Staff đang giữ lease camera. Không có
token thì không xem được, kể cả khi biết URL. Dịch vụ `mediamtx-relay-reaper` hỏi lại
backend mỗi 5 giây cho từng người đang xem và cắt người không còn quyền (End Early, phiên
bị thu hồi, Tour kết thúc, lease Staff hết hạn). Backend không trả lời thì không ai mới vào
xem được, người đang xem vẫn xem tiếp.

**Video dự phòng (ADR-0063).** Video dự phòng của Tour cũng đi qua relay này, trên path
`fallback-<tourId>`, với cùng luật token và reaper. Staff tải video lên Cloudinary (dạng
`authenticated`, chỉ mở được bằng link có chữ ký mà chỉ backend tạo được). Khi người xem đầu
tiên có token mở path đó, MediaMTX chạy `mediamtx-relay-fallback`: script hỏi backend
`/api/internal/stream-relay/fallback-source` (kèm khoá relay) lấy link đã ký, rồi `ffmpeg`
phát lặp lên RTSP chỉ nghe ở `127.0.0.1:8554` (backend cũng kiểm quyền phát: user
`fallback`, mật khẩu là khoá relay). Không ai xem trong 10 giây thì MediaMTX tắt ffmpeg.
Theo ADR-0075 giai đoạn 2, script còn hỏi `/api/internal/stream-relay/fallback-position`
lúc bắt đầu và mỗi `FALLBACK_POLL_SECONDS` (mặc định 3) giây: video phát từ đầu cho tới khi
Operator chọn một POI trên màn hình vận hành; mỗi lần Operator chọn (kể cả chọn lại đúng POI
cũ) thì script dừng rồi chạy lại ffmpeg ở mốc của POI đó (người xem thấy trình phát nối lại
trong chốc lát). Robot đi tới đâu không làm video nhảy. Hỏi không được thì video cứ phát tiếp. Cần chạy lại `install-relay.sh` để có script mới.
Hình được Cloudinary chuyển sẵn sang H.264 Baseline nên ffmpeg chỉ chép hình, chỉ đổi tiếng
sang Opus (rất ít CPU). Học sinh không bao giờ thấy địa chỉ video. API cần thêm
`Cloudinary__CloudName`, `Cloudinary__ApiKey`, `Cloudinary__ApiSecret` (installer in nhắc).

Không mã hoá lại ở đâu cả nên NUC và EC2 gần như không tốn CPU. Chi phí là băng
thông ra của EC2: mỗi người xem nhận đúng `QUEST_VIDEO_BITRATE`. Ở 2 Mbit/s,
40 học sinh x 1 giờ khoảng 36 GB; AWS miễn phí 100 GB ra Internet mỗi tháng.

**1. DNS + AWS (một lần)**

- Bản ghi `A`: `stream.fptcampustour.cloud` → Elastic IP của EC2.
- Security Group của EC2, inbound: `8889/tcp`, `8189/udp`, `8189/tcp`, `8890/udp`
  (nguồn `0.0.0.0/0`).
- Chứng chỉ cho `stream.fptcampustour.cloud`, cùng cách đang làm cho `api.`
  (Certbot DNS-01, xem `backend/docs/ec2-deployment.md`), ví dụ
  `sudo certbot certonly --dns-<plugin> -d stream.fptcampustour.cloud`.
  Cách khác nếu mở được cổng 80: `sudo certbot certonly --standalone -d stream.fptcampustour.cloud`.

**2. EC2: cài (hoặc cài lại) relay**

```bash
# trên máy có repo: scp robot/quest-stream/relay/install-relay.sh <user>@<EC2>:~
sudo ROBOT_CODE=<mã robot có kính, ví dụ amr_01> bash install-relay.sh stream.fptcampustour.cloud
```

Script tải MediaMTX, tạo mật khẩu và khoá relay (một lần, `/etc/mediamtx-relay/secrets.env`;
bản cài cũ được thêm `RELAY_KEY`, mật khẩu NUC giữ nguyên), chép chứng chỉ, cài dịch vụ
`mediamtx-relay` và `mediamtx-relay-reaper`, hook gia hạn Certbot, rồi in ra:

- năm dòng `QuestRelay__...` cho API;
- dòng `RELAY_SRT_URL=...` cho NUC (không đổi nếu đã cài trước đây).

API mặc định là `https://api.<phần sau dấu chấm đầu của tên miền>`; khác thì đặt `API_URL=...`.
In lại: `sudo bash install-relay.sh stream.fptcampustour.cloud --show`.
Log: `journalctl -u mediamtx-relay -u mediamtx-relay-reaper -f`.

**2b. EC2: cho API biết relay**

Chép năm dòng `QuestRelay__...` vào `/etc/campustour/api.env` rồi khởi động lại API
(như khi đổi cấu hình khác của API, `backend/docs/ec2-deployment.md`). Thiếu các dòng này
thì API không cấp token và relay từ chối mọi người xem: an toàn, nhưng không ai có hình.

```bash
curl -s -o /dev/null -w '%{http_code}\n' -X POST -H 'Content-Type: application/json' \
  -d '{"action":"read","path":"quest","query":""}' \
  "https://api.fptcampustour.cloud/api/internal/stream-relay/auth?key=$(sudo grep -Po '^RELAY_KEY=\K.*' /etc/mediamtx-relay/secrets.env)"
# 403 = API đã nhận khoá và từ chối người xem không có token (đúng). 401 = API chưa có QuestRelay__*.
```

**3. NUC: đẩy lên relay**

```bash
cd ~/smart-campus-tour/robot/quest-stream
nano relay-push.env                      # dán dòng RELAY_SRT_URL=... từ bước 2
bash scripts/install-relay-push.sh       # cài + chạy dịch vụ quest-relay-push
journalctl -u quest-relay-push -f        # không có lỗi là đang đẩy
```

Mặc định dịch vụ **chỉ đẩy khi `robot nav --fleet` đang chạy** (lúc đó web mới chạy Tour được),
và dừng vài giây sau khi phiên đó kết thúc: luồng lên relay tốn khoảng 1.5 Mbit/s đường lên, rất
nặng khi NUC dùng hotspot điện thoại. Lúc chờ, log ghi `RELAY_PUSH idle until robot nav --fleet runs`.
Cần xem kính mà không chạy `robot nav --fleet` (ví dụ Staff kiểm tra kính) thì thêm dòng
`RELAY_PUSH_WHEN=always` vào `relay-push.env` rồi `sudo systemctl restart quest-relay-push`.

Giảm băng thông (khuyên dùng khi phát ra Internet), trong `quest-stream.env`:
`QUEST_VIDEO_BITRATE=2M`, `QUEST_VIDEO_MAXRATE=2500k`, rồi `sudo systemctl restart quest-stream`.

Kiểm tra trên EC2: `curl -s localhost:9997/v3/paths/get/quest` phải có `"ready": true`
(NUC phát được nghĩa là API đã nhận mật khẩu của NUC). Mở
`https://stream.fptcampustour.cloud:8889/quest` trong Chrome: **không** được thấy hình
(không có token). Hình chỉ hiện trên trang học sinh hoặc trang "Kiểm tra trước khi bắt đầu".

**4. Vercel**

Project web → Settings → Environment Variables: **xoá** `VITE_QUEST_WHEP_URL` (bản build
production không còn đọc biến này), rồi Redeploy. Trang lấy địa chỉ relay và token từ API.

| Triệu chứng | Nguyên nhân thường gặp |
|---|---|
| `quest-relay-push` log `Input/output error` liên tục | sai `RELAY_SRT_URL`, hoặc `8890/udp` chưa mở trong Security Group |
| log `404 Not Found` | stream trên NUC chưa `live` (`curl localhost:8080/status`) |
| Web không có hình kính, log `RELAY_PUSH idle until robot nav --fleet runs` | đúng thiết kế: chưa chạy `robot nav --fleet`; cần xem ngay thì đặt `RELAY_PUSH_WHEN=always` (bước 3) |
| Trang `:8889/quest` mở được nhưng xoay mãi | `8189/udp` và `8189/tcp` chưa mở, hoặc sai IP công khai (chạy lại script với `PUBLIC_IP=<Elastic IP>`) |
| Trình duyệt báo lỗi chứng chỉ | chứng chỉ không đúng tên `stream.fptcampustour.cloud` |
| `quest-relay-push` bị từ chối sau khi cài lại relay | API chưa có `QuestRelay__PublishUser`/`QuestRelay__PublishPasswordSha256`, hoặc API đang không chạy (relay hỏi API cả khi NUC phát) |
| Trang học sinh "Mất tín hiệu", log relay `authentication failed` | API trả 401: thiếu hoặc sai `QuestRelay__Key`; hoặc `QuestRelay__RobotCode` không phải robot của Tour |
| "Chưa mở được video dự phòng", log relay `no fallback video for fallback-…` | Tour không RUNNING, chưa tải video lên, hoặc API thiếu `Cloudinary__*` |
| Video dự phòng mở được nhưng đen hoặc báo lỗi ngay sau khi tải lên | Cloudinary còn đang chuẩn bị bản 720p (vài phút sau khi tải lên); thử lại sau |
| Log reaper `recheck ... answered 401` | `reaper.env` và `api.env` khác khoá: chạy lại install-relay.sh rồi chép lại dòng `QuestRelay__Key` |

### Dời relay sang Singapore (giảm trễ, hình mượt hơn)

Hình đi qua Internet hai lần: NUC → relay (SRT), relay → học sinh (WebRTC). Robot và học sinh ở
Việt Nam, nên relay đặt ở Singapore (`ap-southeast-1`) thì cả hai chặng ngắn lại. Mất gói trên Wi-Fi
robot cũng được gửi lại kịp hơn: SRT chỉ gửi lại được trong bộ đệm `latency=300000` (300 ms), và bộ
đệm này cần lớn hơn RTT vài lần. Với relay ở xa (Mỹ, hoặc Sydney), 300 ms chỉ đủ cho khoảng một lần
gửi lại.

Coi chừng nhầm region: Singapore là **`ap-southeast-1`**; `ap-southeast-2` là **Sydney**. Đo ngày
03/12/2026: `stream.` và `api.fptcampustour.cloud` cùng trỏ về một IP thuộc dải `ap-southeast-2` (Sydney)
theo `ip-ranges.amazonaws.com`, bắt tay TCP từ một máy ở Việt Nam mất khoảng 250 ms. Security Group chặn
ICMP nên `ping` không trả lời; đo bằng thời gian kết nối TCP, từ NUC:

```bash
for i in 1 2 3 4 5; do curl -s -o /dev/null -m 10 -w '%{time_connect}\n' https://stream.fptcampustour.cloud:8889/; done
# xấp xỉ một RTT; Singapore thường dưới 0.08 s từ Việt Nam
```

Chỉ cần dời **relay**, backend giữ nguyên chỗ cũ. Relay chỉ hỏi API lúc có người mở kết nối và mỗi
5 s cho reaper, không nằm trên đường đi của hình. Đường tiếng Staff (`voice-<tourId>`) và video dự
phòng (`fallback-<tourId>`) đi cùng relay nên cũng được dời theo.

Giữ **cùng tên miền và cùng file bí mật** thì API, NUC và Vercel không phải sửa gì, chỉ đổi DNS:

1. Tạo máy Ubuntu nhỏ ở Singapore (EC2 `t3.small`/`t4g.small`, hoặc Lightsail). Relay chỉ chép
   gói, CPU rất thấp. Gắn IP tĩnh (Elastic IP, hoặc Static IP của Lightsail). Chi phí chính là
   băng thông ra (mỗi người xem nhận đúng `QUEST_VIDEO_BITRATE`). Gói Lightsail có kèm sẵn một
   lượng băng thông ra; xem bảng giá AWS hiện tại trước khi chọn.
2. Mở cổng vào (Security Group, hoặc tab Networking của Lightsail): `8889/tcp`, `8189/udp`,
   `8189/tcp`, `8890/udp`; thêm `80/tcp` nếu lấy chứng chỉ bằng `--standalone`.
3. Chép file bí mật từ máy cũ sang máy mới (giữ nguyên mật khẩu NUC, khoá relay, passphrase SRT):

   ```bash
   # máy cũ
   sudo cat /etc/mediamtx-relay/secrets.env        # chép nội dung, KHÔNG commit, KHÔNG dán vào chat
   # máy mới
   sudo install -d -m 0750 /etc/mediamtx-relay
   sudo nano /etc/mediamtx-relay/secrets.env       # dán vào
   sudo chmod 600 /etc/mediamtx-relay/secrets.env
   ```

4. Lấy chứng chỉ `stream.fptcampustour.cloud` trên máy mới. Dùng DNS-01 như mục 1 ở trên thì làm
   được ngay cả khi DNS còn trỏ về máy cũ. Dùng `--standalone` thì phải đổi DNS (bước 6) trước.
5. Cài relay trên máy mới, chỉ rõ API vì API không ở máy này:

   ```bash
   sudo ROBOT_CODE=amr_01 API_URL=https://api.fptcampustour.cloud PUBLIC_IP=<IP tĩnh mới> \
     bash install-relay.sh stream.fptcampustour.cloud
   sudo bash install-relay.sh stream.fptcampustour.cloud --show   # các dòng phải giống hệt bản in trên máy cũ
   ```

   Với Cloudinary (video dự phòng) API vẫn giữ `Cloudinary__*` như cũ; máy mới chỉ cần `ffmpeg`
   (script tự cài).
6. Đổi bản ghi `A` của `stream.fptcampustour.cloud` sang IP mới (nên hạ TTL xuống 60 s từ hôm trước).
7. Cho NUC nối lại để phân giải DNS mới: `sudo systemctl restart quest-relay-push`.
8. Kiểm tra trên máy mới: `curl -s localhost:9997/v3/paths/get/quest` có `"ready": true`; mở trang học
   sinh (hoặc "Kiểm tra trước khi bắt đầu") thấy hình; `ping` từ NUC ra RTT mới.
9. Chạy ổn một buổi Tour rồi mới gỡ relay trên máy cũ: `sudo bash install-relay.sh --remove`
   (giữ lại `/etc/mediamtx-relay` để quay lại nếu cần: trỏ DNS về IP cũ và cài lại).

Sau khi dời, giữ `latency=300000`. Wi-Fi robot vẫn hay vỡ hình khi đi qua chỗ chuyển điểm phát thì
tăng lên `latency=500000` trong `RELAY_SRT_URL` của NUC (thêm khoảng 0.2 s trễ). Muốn đổi số này cho
mọi lần cài sau thì sửa dòng in `RELAY_SRT_URL` trong `install-relay.sh`.

### Relay đặt tại nhà (máy Windows, WSL2)

Robot, máy ở nhà và học sinh đều ở Việt Nam nên RTT chỉ còn khoảng 10–40 ms. Vẫn giữ cùng tên miền và
cùng file bí mật như mục trên, nên API, NUC và Vercel không phải sửa gì. Khác với máy cloud ở bốn điểm:

**Kiểm tra trước, thiếu một điều là không dùng được:**

- **IP công khai, không phải CGNAT.** IP phía WAN trong trang quản trị modem phải trùng với IP mà một
  trang "what is my IP" thấy từ mạng nhà. Nếu khác nhau, hoặc IP WAN dạng `100.64–127.x.x`, `10.x.x.x`, thì
  phải gọi nhà mạng xin IP public.
- **Upload đủ:** số người xem × `QUEST_VIDEO_BITRATE` (20 người × 2.5 Mbit/s = 50 Mbit/s), đo bằng dây LAN.
- **Mạng campus cho NUC gửi UDP ra cổng 8890.** Chưa chắc thì thử bước 9 trước khi hẹn Tour.
- **Máy luôn bật trong giờ Tour** (nên có UPS). Mất điện hay mất mạng ở nhà là cả Tour mất hình.

**1. Ubuntu trong WSL2, mạng mirrored.** WSL2 mặc định nằm sau NAT riêng, UDP từ ngoài không vào được.
Chế độ mirrored (Windows 11 22H2 trở lên) cho WSL dùng chung card mạng với Windows. PowerShell:

```powershell
wsl --install -d Ubuntu-24.04
notepad "$env:USERPROFILE\.wslconfig"   # ghi 2 dòng: [wsl2]  và  networkingMode=mirrored
```

Trong Ubuntu, bật systemd (`install-relay.sh` cài dịch vụ systemd), rồi `wsl --shutdown` để áp dụng:

```bash
printf '[boot]\nsystemd=true\n' | sudo tee /etc/wsl.conf
```

**2. Mở cổng trên Windows** (PowerShell chạy Administrator). Ở chế độ mirrored, Hyper-V firewall chặn
kết nối vào WSL, nên mở riêng cho WSL (`{40E0AC32-...}` là mã của WSL):

```powershell
New-NetFirewallHyperVRule -Name QuestRelayTcp -DisplayName "Quest relay TCP" -Direction Inbound -VMCreatorId '{40E0AC32-46A5-438A-A0B2-2B479E8F2E90}' -Protocol TCP -LocalPorts 8889,8189 -Action Allow
New-NetFirewallHyperVRule -Name QuestRelayUdp -DisplayName "Quest relay UDP" -Direction Inbound -VMCreatorId '{40E0AC32-46A5-438A-A0B2-2B479E8F2E90}' -Protocol UDP -LocalPorts 8189,8890 -Action Allow
powercfg /change standby-timeout-ac 0   # không cho máy ngủ khi cắm điện
```

**3. Modem:** cố định IP LAN cho máy Windows (DHCP reservation), rồi chuyển cổng (port forwarding/NAT)
`8889/tcp`, `8189/tcp`, `8189/udp`, `8890/udp` về IP đó.

**4. Giữ WSL chạy cả khi không ai đăng nhập.** WSL tự tắt khi không còn chương trình Windows nào giữ nó.
Task Scheduler → Create Task: trigger *At startup*, chọn *Run whether user is logged on or not*,
action `wsl.exe` với tham số `-d Ubuntu-24.04 --exec sleep infinity`.

**5. DDNS:** IP nhà mạng cấp có thể đổi sau mỗi lần modem khởi động lại. Cần thứ gì đó cập nhật
`stream.fptcampustour.cloud` theo IP mới (TTL 60 s): client DDNS của nhà cung cấp DNS đang giữ tên miền
(ví dụ `ddclient` chạy trong WSL), hoặc DDNS có sẵn trong modem (no-ip, DynDNS…) và đặt
`stream.` là `CNAME` tới tên DDNS đó.

**6. Chứng chỉ:** modem nhà thường không mở cổng 80, nên dùng DNS-01 như mục "1. DNS + AWS" ở trên.

**7. Cài relay** trong Ubuntu, sau khi chép `secrets.env` từ máy cũ (bước 3 của mục trên).
`DYNAMIC_IP=1` cài thêm timer `mediamtx-relay-ip-watch`: mỗi phút đọc lại IP của tên miền, thấy IP mới
thì sửa `webrtcAdditionalHosts` và khởi động lại relay (người xem đang xem sẽ tự nối lại). DNS không
trả lời thì giữ nguyên IP cũ.

```bash
sudo DYNAMIC_IP=1 ROBOT_CODE=amr_01 API_URL=https://api.fptcampustour.cloud \
  bash install-relay.sh stream.fptcampustour.cloud
sudo bash install-relay.sh stream.fptcampustour.cloud --show   # phải giống hệt bản in trên máy cũ
journalctl -u mediamtx-relay-ip-watch                          # các lần IP đổi
```

**8. Chuyển DNS sang nhà và cho NUC nối lại:** làm giống bước 6–7 của mục trên.

**9. Kiểm tra từ mạng ngoài** (4G điện thoại, hoặc từ NUC): mở trang học sinh thấy hình. Nhiều modem
không hỗ trợ NAT loopback, nên mở tên miền từ chính mạng nhà có thể không lên hình dù người ngoài vẫn xem
được. Đo RTT từ NUC bằng lệnh `curl ... time_connect` ở mục trên.

Quay về máy cloud: trỏ DNS về IP cũ, chạy lại `install-relay.sh` trên máy đó (không có `DYNAMIC_IP`), rồi
`sudo systemctl restart quest-relay-push` trên NUC.

Chưa đưa qua relay: đàm thoại staff (`quest-mic`, `staff-mic`) và
`VITE_QUEST_STATUS_URL` (`/device`) vẫn chỉ chạy trong LAN.

## Ngoài LAN

Người xem khác mạng với NUC cần STUN (và thường TURN): đặt
`VITE_QUEST_ICE_SERVERS=stun:stun.l.google.com:19302` cho web, và thêm máy
chủ đó vào `webrtcICEServers2` trong `/usr/local/etc/mediamtx.yml`; trang phải
chạy HTTPS. Demo trong trường nên để máy xem và NUC cùng mạng.

## Giới hạn hiện tại

- Chưa chạy trên Quest 3 + NUC thật (đã test bằng kính giả lập + MediaMTX giả;
  client WebRTC đã chạy thử trong Chromium thật với server WHEP giả). Cần kiểm
  tra: `screenrecord` trả khung stereo, `QUEST_CROP_KEEP`, CPU của NUC, độ trễ.
- `screenrecord` là hình "mirror" của kính (có méo ống kính), không phải camera thật.
- Kính tự ngủ khi không ai đeo; `QUEST_KEEP_AWAKE` dùng broadcast không chính thức.
- Không có âm thanh (`-an`).
- Chạy trực tiếp trên host NUC (cần USB/adb), không nằm trong image Docker ROS của `robot/`.
