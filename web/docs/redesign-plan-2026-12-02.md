# Kế hoạch thiết kế lại giao diện: bản tổng hợp (02/12/2026)

Tài liệu này gộp bốn nguồn thành một kế hoạch duy nhất:

- [`ui-guidelines-audit-2026-12-02.md`](ui-guidelines-audit-2026-12-02.md): rà theo Web Interface Guidelines, Đợt 1 đến 4. Đợt 1 đã làm.
- [`design-critique-2026-12-02.md`](design-critique-2026-12-02.md): phê bình thiết kế, ngữ pháp thao tác, giai đoạn G0 đến G5.
- [taste-skill](https://github.com/Leonxlnx/taste-skill) 2.5.1: gu thẩm mỹ cho trang công khai, tức hệ thống, bố cục, ảnh, chữ và chuyển động.
- [gsap-skills](https://github.com/greensock/gsap-skills): cách viết chuyển động GSAP đúng trong React.

Tài liệu không chép lại hai tài liệu cũ, chỉ trỏ tới chúng. Chỗ nào taste-skill thay đổi một đề xuất cũ thì ghi rõ ở mục 2.3.

**Cách dùng hai skill.** Cả hai được đọc như tài liệu tham khảo. Không cài, không chạy script nào của chúng: `gate.mjs`, `deal.mjs`, `start.mjs`, `moments.mjs` và Stop hook trong frontmatter của taste-skill. Vì vậy, những lựa chọn mà taste-skill muốn "chia bài" bằng script (kiểu hero, bảng màu, moment) ở đây được chọn bằng lập luận, và lý do ghi ngay cạnh. Các bước kiểm của taste-skill được chuyển thành tiêu chí nghiệm thu thủ công ở mục 6.

---

## 1. Định hướng trong một câu

**Bình tĩnh, rõ việc, thật.**

| Nguyên tắc | Nghĩa trên màn hình | Nguồn |
|---|---|---|
| **Thật** | Ảnh thật của campus và robot, giao diện thật của trang Học sinh, số liệu thật. Không dashboard dựng bằng div, không giá trị chạy vòng giả làm dữ liệu trực tiếp | taste house rule 6, AGENTS "không dữ liệu giả", critique 5.1 |
| **Một** | Một màu nhấn, một nút tô đầy trong mỗi vùng nhìn, một kiểu thẻ, một thang chữ, một moment đáng nhớ trên trang công khai | taste "One system", critique 3.1 |
| **Yên** | Chuyển động chỉ ở ba chỗ: hero xuất hiện một lần, một moment, lớp hover/nhấn. Cuộn trang không làm gì khác chuyển động | taste `motion.md`, scroll-craft |

---

## 2. Áp taste-skill vào dự án này

### 2.1 Phân loại trang

taste-skill bắt ghi "loại trang" ở dòng đầu kế hoạch, vì loại trang quyết định mọi thứ khác.

| Bề mặt | Loại | Lý do |
|---|---|---|
| Trang công khai `/`, `/ben-trong-robot`, `/lai-thu-robot` | **tech** (page type `software`, site-kind `tech`) | Thứ được giới thiệu là robot AMR, Digital Twin và một ứng dụng web. Đây đúng là "chủ đề kỹ thuật" mà house rule 8 cho phép dùng một hiệu ứng 3D |
| Đăng nhập, 404 | Thuộc hệ của trang công khai | Cùng lớp CSS `.lp` |
| Học sinh, Đại diện, Staff, Kỹ thuật, Admin | **Không phải trang công ty** | taste-skill viết cho website giới thiệu. Ở đây chỉ lấy phần "hệ thống": một màu nhấn, chữ, nút, focus, token hover/nhấn và quy tắc nhãn nút. Không lấy "một section một màn", moment hay ảnh |

Loại **tech** cho phép:
- một hiệu ứng (ở đây là robot 3D có sẵn trong `TechDrive`);
- một moment cuộn, điều khiển bằng GSAP ScrollTrigger trong đúng section của nó;
- một `app-frame` lớn chứa giao diện thật của sản phẩm;
- nền tối một lần;
- tối đa 4 WebGL context.

Loại tech vẫn **cấm**:
- reveal khi cuộn;
- parallax;
- thư viện smooth-scroll;
- vòng lặp nhấp nháy;
- ease nảy.

### 2.2 Những gì lấy cho console

Lấy:
- token thời gian hover/nhấn (mục 4.2);
- focus ring 2px, không có transition;
- quy tắc nhãn nút: động từ cộng đối tượng, mỗi ý định một tên (khớp critique 3.3);
- chữ người đọc từ 14px trở lên, mức tương phản nội dung 4.5:1, không chữ in hoa giãn chữ;
- "nhấn mạnh bằng tương phản, không bằng màu".

Không lấy:
- chiều cao section theo màn hình;
- ảnh;
- moment;
- quy tắc 60 đến 80 chữ mỗi màn.

### 2.3 Chỗ taste-skill khác với đề xuất cũ hoặc với quy tắc dự án

| Chủ đề | Trước đây | taste-skill nói | Chốt |
|---|---|---|---|
| Smooth scroll | Landing dùng Lenis (`PublicHomePage.tsx:52`) | Không thư viện smooth-scroll trên mọi trang | **Bỏ Lenis.** Cuộn gốc của trình duyệt, đúng cả với người dùng bàn phím và trình đọc màn hình |
| Đỉnh ghim | Critique 5.2: "một màn ghim" (hiện dùng `pin: true`, `end: '+=1500'`) | Chỉ ghim bằng `position: sticky` trong section cao 2 màn; ScrollTrigger không dùng `pin` | Moment ở mục 4.5 dùng sticky cộng scrub |
| Chú thích ảnh | Critique 5.1: ghi "Ảnh chụp giao diện" | Không chú thích dưới ảnh; nguồn ảnh gom vào một dòng ở footer | Không chú thích. `alt` nói rõ đây là ảnh chụp giao diện từ buổi chạy thử |
| Chữ trên video hero | Critique 5.1: thay `text-shadow` bằng scrim gradient | Không scrim, không gradient trên ảnh. Chữ đặt trên phần tối, trống của khung hình, hoặc trên một hộp đặc | **Hộp đặc** sau chữ hero, kiểm cả ở khung cắt 390px |
| Kicker, eyebrow | Critique: giữ eyebrow ở hero | Không chữ in hoa giãn chữ; hero có tối đa một mức chữ nhỏ phụ | Kicker hero viết thường, cỡ 14px, hoặc bỏ. `PageHeader` của console vẫn chờ quyết định G0 |
| Font | Be Vietnam Pro | Thư viện font của skill (Geist, Host Grotesk...) được chọn theo loại trang | **Giữ Be Vietnam Pro.** Font của skill phải được kiểm đủ dấu tiếng Việt trước, Be Vietnam Pro làm cho tiếng Việt. Chỉ siết tracking và độ đậm (mục 3.3) |
| Màu nhấn thứ hai | Lime `#d6f18d` ở pin, dòng nhắc cuộn, chấm gõ | Tối đa một màu nhấn, giao diện trung tính 90 đến 95% | Bỏ lime, chỉ còn teal `#0a6d80` |
| Tab, carousel | Landing không có tab tự đổi hay carousel | Tab chỉ đổi khi bấm, không carousel | Giữ nguyên, không thêm |
| Câu hỏi thường gặp | Chưa có | Mọi câu trả lời mở sẵn, không accordion | Section câu hỏi mở sẵn |
| Kit CSS/JS của skill | Không có | Chép `assets/` vào `public/` | **Không chép.** AGENTS chỉ cho một lớp CSS công khai (`landing.css`). Chỉ lấy con số và quy tắc, viết lại bằng mã của mình |

---

## 3. Hướng mỹ thuật cho trang công khai

### 3.1 Kế hoạch theo màn (1440×900)

Quy tắc: mỗi section cao đúng 1 hoặc 2 màn. Hero đứng một mình ở màn đầu. Tiêu đề h2 nằm trên cùng, không căn giữa theo chiều dọc. Lề trái và lề phải bằng nhau.

Hiện tại các section cao 900, 1125, 889, 1007, 928 và 600px: không section nào trừ hero khớp 1 màn.

| # | id | Một ý | Hình | Số màn | Chuyển động và lý do |
|---|---|---|---|---|---|
| 1 | `#top` hero | Đây là tour campus trực tuyến có robot dẫn đường, cho các trường | Ảnh hoặc video thật từ camera robot trong khuôn viên | 1 | Hero xuất hiện một lần: "tên dịch vụ đến trước, rồi việc cần làm" |
| 2 | `#trai-nghiem` | Học sinh thấy gì trên trình duyệt | `app-frame`: ảnh chụp lớn trang Học sinh thật (video, bản đồ 2D, hỏi AI riêng), một cửa sổ chạy hết `.wrap` | 1 | Không. Chỉ hover |
| 3 | `#quy-trinh` | Một buổi tour diễn ra thế nào | Ảnh render campus thật từ mô hình Digital Twin, đường robot vẽ lên trên | **2 (moment)** | **Moment `pinned-chapters`**: 3 bước đứng cạnh một khung; đường đi tự vẽ khi cuộn. Đây là chữ ký của sản phẩm |
| 4 | `#gioi-thieu` | Nhân viên theo dõi tour qua Digital Twin | Ảnh chụp Digital Twin thật | 1 | Không |
| 5 | `#cong-nghe` | Bên trong robot | Robot 3D (`TechDrive`): đây là **một hiệu ứng duy nhất** của trang | 1 | Mô hình 3D có nút tạm dừng nếu chạy quá 5 giây. Trên điện thoại và khi giảm chuyển động thì là ảnh tĩnh |
| 6 | `#cau-hoi` | Câu nhà trường hay hỏi | Không ảnh, chữ là chính | 1 | Không |
| 7 | `footer.closing` | Lời mời và các liên kết | Phần kết cùng hàng liên kết | 1 | Không |

Tổng cộng 8 màn, 7 khối. Theo `moments.md`, trang dưới 8 section chỉ có **một** moment.

Hiện trang có 5 section nội dung cộng CTA. Section câu hỏi là mới. Câu trả lời lấy từ phạm vi đã duyệt:
- mã truy cập cá nhân;
- điểm xem chung cho phòng máy chiếu;
- thuyết minh được duyệt trước;
- xóa dữ liệu người xem sau 30 ngày (FR-29).

### 3.2 Hero

**Bố cục `photo`** (một trong 11 kiểu hero của skill):
- khung hình thật chạy tràn hero;
- chữ đặt trong một hộp đặc ở phần trống của ảnh;
- nút chính nằm trong hero ở mọi cỡ màn;
- h1 tối đa 3 dòng, cả ở 390px.

Vì sao chọn `photo`:
- dự án có thứ không ai khác có, là hình từ chính camera robot;
- `split` sẽ thu nhỏ hình;
- `statement` (hero toàn chữ) bỏ phí tài sản này.

**Chữ hiện tại, đối chiếu luật chữ của skill (`copy.md`):**

| Chỗ | Hiện tại | Vấn đề | Đề xuất (chờ dữ kiện thật) |
|---|---|---|---|
| Kicker (`Hero.tsx:41`) | "CAMPUS TOUR · TRẢI NGHIỆM TỪ XA" | Chữ in hoa giãn chữ | Bỏ, hoặc một dòng 14px viết thường có một sự thật, ví dụ ngày Tour mở đăng ký |
| h1 (`Hero.tsx:42`) | "Khám phá campus từ bất cứ đâu." | Câu tạo cảm xúc, không gọi tên loại dịch vụ và người mua | "Tour campus trực tuyến cho các trường THPT" |
| Dòng dẫn (`Hero.tsx:46`) | "Một robot dẫn đường. Cả lớp cùng trải nghiệm..." | Hai mảnh câu, chưa có sự thật cứng | "Robot đi qua [N] điểm trong khuôn viên. Học sinh xem trực tiếp trên trình duyệt, nghe thuyết minh đã duyệt và hỏi AI riêng." |
| Nút phụ (`Hero.tsx:66`) | "Tìm hiểu hệ thống" | Thuộc nhóm bị cấm ("Learn more") | "Xem bên trong robot" (mở `/ben-trong-robot`, trang đã có) |
| Nút chính | "Xem hành trình" (neo `#quy-trinh`) | Không phải giao dịch chính | Hành động chính của trang (mục 7, câu 2), cùng một chữ ở nav, hero và phần kết |
| Chân hero (`Hero.tsx:68`) | "CÔNG NGHỆ KẾT NỐI CON NGƯỜI VỚI NHỮNG CHÂN TRỜI MỚI" | Khẩu hiệu, in hoa | Bỏ |
| CTA (`CtaBand.tsx:24`) | "Một campus. Nhiều góc nhìn mới." | Hai mảnh câu, không danh từ chỉ vật | Tiêu đề phần kết gọi tên việc, ví dụ "Đăng ký Tour cho đoàn của trường" |

**Sự thật cứng ở màn đầu.** Skill yêu cầu một con số, địa điểm hoặc ngày trên màn đầu. Dự án chưa có con số nào đã xác nhận để in, nên `[N]` ở trên là chỗ trống chờ chủ dự án điền (mục 7). Không xuất bản chỗ trống.

Lưu ý: `landing-content.ts:136` có bộ số "500+ lượt tham quan/tháng, 5 ngôn ngữ, 99% hoạt động". `Metrics.tsx` không còn được trang chủ import, nên đây là mã chết. Mục "5 ngôn ngữ" còn trái với `ai-assistant` "single project language". Xóa cùng đợt dọn mã chết (audit Đợt 4).

### 3.3 Hệ thống hình

**Màu**
- Giao diện trung tính 90 đến 95%.
- Một màu nhấn teal `#0a6d80` (tối: `#34d3ef`), dùng cho:
  - nút chính, là nút tô đầy duy nhất;
  - focus ring;
  - liên kết;
  - trạng thái trong hình;
  - một dải thương hiệu.
- Nhãn trên nền nhấn đạt 4.5:1; màu nhấn trên nền đạt 3:1.
- Bỏ lime.
- Không tím hoặc oải hương ở bất kỳ đâu.

**Nền**
- Ba token: nền chính, nền phụ và nền tối (một lần, cho `#cong-nghe`).
- Các section phân tách bằng đổi nền hoặc khoảng trắng, không kẻ đường ngăn.

**Bo góc**
- `soft` 8/12/20: điều khiển 8, panel 12, thẻ và khung 20.
- Cửa sổ `app-frame` một bán kính, viền 1px.

**Chữ**
- Be Vietnam Pro.
- Tiêu đề 600, tracking khoảng -0.03em; h1 ở 1440px khoảng 60 đến 72px.
- Chữ đọc 16px trở lên, line-height 1.5 đến 1.8, dòng tối đa khoảng 62 ký tự.
- Số dùng `tabular-nums`.
- Không chữ dưới 13px.
- Mỗi loại phần tử một cỡ trên toàn trang.

**Nút**
- Cao 44px, nhãn 16px, đệm ngang 24px.
- Tối đa hai nút một hàng; toàn chiều rộng trên điện thoại.
- Một kiểu nút phụ.
- Mũi tên một kiểu, chỉ trên nút cần.

**Ảnh**
- Cần chụp từ một buổi chạy thử:
  - 3 đến 5 khung camera robot;
  - trang Học sinh ở 3 trạng thái (chờ, đang đi, tại điểm dừng);
  - Digital Twin;
  - robot trên bàn kỹ thuật.
- Không ảnh stock "người nhìn màn hình".
- Mỗi ảnh dùng một lần.
- Nếu phải dùng ảnh thay thế, ghi nguồn trong một dòng ở footer.

### 3.4 Giọng chữ

Thẻ giọng: **một người vận hành điềm đạm giải thích cho thầy cô**.

Quy tắc:
- Câu ngắn, danh từ cụ thể. Không khẩu hiệu, không câu hỏi tu từ.
- Tiêu đề section gọi tên vật: "Màn hình học sinh", "Một buổi Tour", "Bên trong robot", "Câu hỏi của nhà trường".
- Nút là động từ cộng đối tượng.
- Trang có tối đa 10 nhãn nút khác nhau.
- Hành động chính viết giống nhau ở mọi chỗ nó xuất hiện.
- Khoảng 60 đến 80 chữ mỗi màn, không tính chữ trong ảnh giao diện.
- Hai mảnh câu ("X. Y.") tối đa một lần trên trang.

---

## 4. Hệ chuyển động

### 4.1 Ba lớp, ngoài ra không gì chuyển động

1. **Hero xuất hiện**: một lần khi tải trang, khoảng 1.1 giây.
2. **Một moment**: `#quy-trinh`, gắn với thanh cuộn, nằm trong section của nó.
3. **Hover và nhấn**: trên mọi nút, liên kết, thẻ có liên kết và ảnh có liên kết.

Riêng trang tech được thêm:
- **mô hình 3D** (hiệu ứng duy nhất);
- **tối đa một vòng lặp có hẹn giờ**. Đề xuất không dùng, vì ảnh giao diện thật không cần.

Mỗi chuyển động phải ghi được mục đích trong một dòng. Không nói được mục đích thì cắt.

### 4.2 Token

Đặt một lần:
- biến `--m-*` trong `landing.css` cho CSS;
- hằng `MOTION` trong `landing-motion.ts` cho GSAP.

Console dùng lớp Tailwind có cùng giá trị.

| Token | Giá trị | Dùng cho | Console (Tailwind) |
|---|---|---|---|
| `--m-in` | 150ms | hover vào | `duration-150` |
| `--m-out` | 120ms | hover ra, đóng menu | |
| `--m-press` | 90ms | nhấn | |
| `--m-panel` | 200ms | menu, popover mở | `duration-200` |
| `--m-slide` | 240ms | chỉ báo tab chạy | |
| `--m-image` / `--m-image-out` | 600 / 400ms | ảnh phóng trong khung | |
| `--m-enter` | 700ms mỗi dòng | hero | |
| `--m-settle` | 1.1s | ảnh hero lắng | |

Đường cong (curve):
- **UI:** `cubic-bezier(.2,.8,.2,1)`.
- **Xuất hiện, lắng:** `cubic-bezier(.22,1,.36,1)`, trong GSAP gần với `power4.out`.
- **Di chuyển:** `cubic-bezier(.65,0,.35,1)`, gần với `power2.inOut`.
- **Scrub:** `none`.
- **Cấm:** `back.*`, `elastic`, `bounce` và mọi curve vượt đích. Hiện đang dùng `back.out` ở `PublicHomePage.tsx:99,183,189`.

Khoảng cách chuyển động:
- thẻ nhấc 2px;
- ảnh phóng 1.02 đến 1.03;
- mũi tên 3px;
- menu rơi 6px;
- nút nhích 1px, nhấn lún 1px và co 0.985.

Chỉ animate `transform`, `opacity` và màu. Riêng trong moment được thêm `clip-path` và `stroke-dashoffset`.

### 4.3 Mẫu React (theo gsap-react, gsap-core)

Giữ cách hiện có: `gsap.context()` trong `useLayoutEffect`, truyền scope là root, trả về `ctx.revert()`. Mẫu này đúng theo skill.

**Không thêm `@gsap/react`.** AGENTS chỉ cho thêm dependency khi không có cách hợp lý khác, và `gsap.matchMedia()` đã cho cùng khả năng dọn dẹp.

Đổi nhánh `prefersReducedMotion()` thủ công sang `gsap.matchMedia()` có điều kiện. `RouteMetroStops.tsx:25` đã làm đúng mẫu này. Khi media query đổi (người dùng bật giảm chuyển động, xoay màn hình), GSAP tự revert:

```ts
const mm = gsap.matchMedia(root)
mm.add({ desktop: '(min-width: 1100px)', reduce: '(prefers-reduced-motion: reduce)' }, (context) => {
  const { desktop, reduce } = context.conditions as { desktop: boolean; reduce: boolean }
  if (reduce) return // mọi thứ đứng ở trạng thái cuối, đã có sẵn trong HTML
  heroEntrance(root)
  if (desktop) journeyMoment(root)
})
return () => mm.revert()
```

Các quy tắc đi kèm:
- Không lồng `gsap.context()` trong `matchMedia`.
- Hàm tạo tween sau này (trong handler sự kiện) đăng ký qua `context.add()`, như `RouteMetroStops.tsx:30` đã làm.
- ScrollTrigger tạo theo thứ tự từ trên xuống.
- Gọi `ScrollTrigger.refresh()` sau khi ảnh tải và sau `document.fonts.ready`. Không gọi theo mỗi lần resize, vì GSAP đã tự làm việc đó với debounce 200ms.

### 4.4 Hero xuất hiện

| Phần | Hiện tại (`PublicHomePage.tsx:85-101`) | Mục tiêu |
|---|---|---|
| Ảnh | Từ scale 1.09 và opacity 0.62 lên 1, 1.45 giây | Scale 1.05 về 1 trong 1.1 giây. **Không mờ**: ảnh hero không bao giờ bị ẩn |
| Dòng h1 | Mỗi dòng 1.15 giây, cách nhau 0.14 giây, `power4.out` | Mỗi dòng 700ms, cách nhau 80ms, dòng đầu và dòng cuối cách nhau tối đa 240ms |
| Dòng dẫn, nút | 0.8 giây mỗi phần | 520ms mỗi phần, lên 12px, cách nhau 60ms, bắt đầu khi dòng cuối đi được nửa đường |
| Pin trên ảnh | `back.out(1.6)`, nảy | Đứng yên cùng ảnh |
| Tổng | Khoảng 2.6 giây | Khoảng 1.1 giây, rồi hero đứng yên |

**Mặt nạ dòng và dấu tiếng Việt.** Mặt nạ `overflow: hidden` có thể cắt dấu chồng như "Ẩ", "ệ", "ỡ". Thêm `padding-block: .15em; margin-block: -.15em` cho phần tử mặt nạ, rồi kiểm bằng mắt ở 1440 và 390px.

**SplitText** đã miễn phí trong gói `gsap` từ bản 3.13; dự án đang ở ^3.15. Nó có thể thay các `span` dòng viết tay bằng `SplitText.create(h1, { type: 'lines', mask: 'lines', autoSplit: true })`, để ngắt dòng theo chiều rộng thật. Chỉ làm nếu ở 390px dòng viết tay ngắt sai. Nếu dùng, kiểm lại mặt nạ với dấu.

### 4.5 Moment `#quy-trinh`: đường robot tự vẽ

Đây là dạng `pinned-chapters` của taste-skill: 2 đến 4 bước đứng cạnh một khung. Dự án đã có sẵn các mảnh: `JourneyRouteOverlay`, MotionPathPlugin, và logic đổi bước chỉ khi bước thật sự đổi (`PublicHomePage.tsx:138-145`). Phần này giữ lại.

**Cấu trúc**
- Section cao đúng 2 màn.
- Bên trong là một khối `position: sticky; top: 0; height: 100svh` chứa ảnh campus cùng đường đi bên trái và 3 bước bên phải.

**GSAP**
- Một timeline với một ScrollTrigger: `trigger` là section, `start: 'top top'`, `end: 'bottom bottom'`, `scrub: 0.5`.
- **Không có `pin`.**
- Trong timeline, `strokeDashoffset` của đường và `motionPath` của robot chạy cùng nhau với `ease: 'none'`.
- Bước đang sáng đổi trong `onUpdate`, chỉ khi bước thật sự đổi.

**Trạng thái hai đầu**
- Ở đầu section: đường chưa vẽ, robot ở điểm đầu, bước 1 sáng.
- Ở cuối section: đường đã vẽ đủ, robot ở điểm cuối, bước 3 sáng.
- Cuộn ngược thì chạy lùi.

**Ba bước** (theo phạm vi ADR-0009 và ADR-0010):
1. Đại diện đăng ký đoàn và gửi lời mời.
2. Học sinh vào phòng bằng mã cá nhân, hoặc cả lớp xem chung qua máy chiếu.
3. Robot đi qua từng điểm; thuyết minh đã duyệt; học sinh hỏi AI riêng.

**Khi không có JS, khi giảm chuyển động, và trên điện thoại dưới 640px**
- Đường vẽ sẵn, robot ở cuối.
- 3 bước xếp dọc, mỗi bước kèm hình của nó.
- Section cao theo nội dung.

**Bỏ đi**
- Vòng `lp3-ring` lặp vô hạn ở điểm dừng đang sáng (`home-3d.css:381`). Chỉ báo bước đang sáng là đổi màu, không nhấp nháy.

### 4.6 Lớp hover và nhấn (CSS, không GSAP)

Lớp này viết bằng CSS, không dùng GSAP, cho cả trang công khai lẫn console.

| Phần tử | Chuyển động | Thời gian |
|---|---|---|
| Nút | Nền đậm thêm một bậc, nhích lên 1px; nhấn lún 1px và co 0.985 | 150 / 120 / 90ms |
| Liên kết trong chữ | Gạch chân vẽ từ trái sang phải | 150 / 120ms |
| Thẻ có liên kết | Nhấc 2px, viền đậm một bậc | 180 / 120ms |
| Thẻ không liên kết | Không gì | |
| Ảnh trong thẻ hoặc liên kết | Phóng 1.03 trong khung `overflow: hidden` | 600 / 400ms |
| Focus | Vòng 2px màu nhấn, cách 2px, không transition | 0 |

Hover chỉ bật trong `@media (hover: hover) and (pointer: fine)`. Ngoài media query đó, bàn phím vẫn thấy cùng trạng thái qua `:focus-visible`.

Không có:
- nghiêng, xoay;
- glow, vệt sáng quét;
- nút hút theo con trỏ.

**Cần sửa:** `RouteMetroStops.tsx:30` nhấc điểm dừng 3px và phóng 1.07 bằng GSAP. Đổi sang CSS: nhấc 2px, không phóng.

### 4.7 Chuyển động trong console

Console là công cụ làm việc. Chuyển động chỉ báo **trạng thái đổi**, không trang trí.

**Giữ**
- Hộp thoại và ngăn kéo vào: opacity cộng scale từ 0.95 lên 1, 200ms; ra 120ms.
- Toast.
- Skeleton `animate-pulse`.
- Spinner.
- `console-rise` khi tải lần đầu.
- Một kiểu chỉ báo "trực tiếp": chấm đứng yên, vòng lan ra mỗi 2.4 giây. Hiện có lẫn `animate-ping` và `animate-pulse`.

**Giới hạn**
- Không stagger ngoài lần tải đầu.
- Giá trị đổi (ví dụ pin robot) chỉ nháy nền một lần, 300ms.
- 47 chỗ `motion-reduce:transition-none` hiện có là nền tốt. Mọi overlay mới phải có.

**Cân nhắc**
- `Celebration` (`index.css:136-156`) có pháo giấy `celebrate-burst`. Giữ dấu tích tự vẽ và vòng tròn cho một lần hoàn thành thật (Tour kết thúc). Bỏ các mảnh bay nếu thấy lạc giọng "bình tĩnh".

**Digital Twin**
- Vòng `useFrame` của R3F là chức năng, không phải trang trí.
- Dừng khi tab ẩn.
- Không tự xoay camera.

### 4.8 Hiệu năng

- Chỉ transform và opacity.
- `will-change` chỉ đặt trong lúc phần tử đang chuyển động.
- Trang công khai tối đa 4 WebGL context; hiện chỉ có `TechDrive`.
- Mô hình 3D chỉ mount khi gần vào màn (IntersectionObserver chỉ để mount, không dùng để "hiện dần").
- Bỏ Lenis giúp bớt một vòng `requestAnimationFrame` chạy suốt đời trang (`PublicHomePage.tsx:55-59`).
- Lighthouse không được tụt so với trước; CLS bằng 0 ở hero.

### 4.9 Gỡ và giữ: đối chiếu mã hiện tại

| Chỗ | Hiện tại | Quyết định | Lý do |
|---|---|---|---|
| `PublicHomePage.tsx:52-59`, `SiteNav` `onLockScroll` | Lenis cùng vòng rAF | **Gỡ** | Không smooth-scroll. Neo `#` dùng `scrollIntoView`, tôn trọng giảm chuyển động |
| `landing-motion.ts` `revealOnScroll`, 39 chỗ `data-reveal`, `landing.css:1489-1506` | Hiện dần khi cuộn | **Gỡ** | Không thẻ, hàng hay khối nào hiện ra khi cuộn |
| `PublicHomePage.tsx:104-114` | Ảnh hero trôi theo con trỏ (`quickTo`) | **Gỡ** | Hiệu ứng con trỏ, không có mục đích |
| `PublicHomePage.tsx:117-119` | Parallax ảnh hero; chữ hero mờ đi khi cuộn | **Gỡ** | Parallax, và chữ biến mất trong khi người dùng có thể đang đọc |
| `PublicHomePage.tsx:146-165` | Hành trình ghim bằng `pin: true` | **Làm lại** theo mục 4.5 | Sticky, không pin |
| `PublicHomePage.tsx:169-180` | Parallax ảnh hành trình và ảnh Twin | **Gỡ** | Parallax |
| `PublicHomePage.tsx:182-192` | Pin Twin và hotspot nảy vào (`back.out`) | **Gỡ** | Hiện khi cuộn, ease nảy. Để đứng ở trạng thái cuối |
| `PublicHomePage.tsx:194-203` | Dòng CTA trồi lên; ảnh CTA phóng theo cuộn | **Gỡ** | Lần xuất hiện thứ hai, cộng với scrub ngoài moment |
| `landing-motion.ts` `countUp`, `loopMarquee` | Không ai gọi | **Xóa** | Mã chết |
| `JourneyParts.tsx:105-110` `CyclingStatus` | Đổi giá trị mỗi 2.8 giây | **Gỡ** | Dữ liệu giả (AGENTS), và là "nhấp nháy không lý do" |
| `home-3d.css:144` `lp3-pulse`, `:354` `lp3-ping`, `:393` `lp3-robot-ride`, `:394` `lp3-pan`, `:404` `lp3-bob`, `:413,415` `lp3-blink` | Vòng lặp vô hạn | **Gỡ** | Chấm gõ, nhấp nháy, Ken Burns, chấm thở ngoài một vòng lặp được phép |
| `home-3d.css:363` `lp3-cue` | Dòng nhắc cuộn | **Gỡ** | scroll-craft và taste đều cấm |
| `home-3d.css:241` `lp3-theme-wave` 1.3 giây | Đổi giao diện sáng/tối | **Rút** còn 200 đến 300ms | Phản hồi của một cú bấm, không phải màn trình diễn |
| `TechDrive`, `robot-explode/*` | R3F, đã tôn trọng giảm chuyển động | **Giữ** làm hiệu ứng duy nhất; thêm nút tạm dừng nếu tự chạy quá 5 giây | house rule 8 |
| `RouteMetroStops.tsx:25-45` | `gsap.matchMedia()` đúng mẫu | **Giữ mẫu**, chỉ sửa biên độ (mục 4.6) | |

---

## 5. Thiết kế lại theo bề mặt

Chi tiết từng trang nằm ở critique mục 4 và audit mục A đến H. Bảng dưới chỉ ghi phần taste và chuyển động bổ sung.

| Bề mặt | Đã có kế hoạch ở | Bổ sung từ tài liệu này |
|---|---|---|
| Trang công khai | critique 5, audit H | Toàn bộ mục 3 và 4: 8 màn, hero `photo`, một moment, gỡ chuyển động trái luật, chữ mới, bỏ lime |
| `/ben-trong-robot`, `/lai-thu-robot` | Chưa có | Cùng hệ (chữ, nút, màu). Trang này *là* hiệu ứng 3D, nên không thêm moment hay reveal |
| Đăng nhập, 404 | critique 4.10 | Cùng hệ trang công khai: một thẻ nền đặc, một nút tô đầy, không badge mẫu. 404 sửa tương phản |
| Học sinh `/tour` | critique 4.9, audit C | Giao diện này là "sản phẩm thật" trên landing, nên hoàn thiện nó trước khi chụp ảnh cho G4. Chuyển động: khi robot tới điểm dừng, highlight một lần; bình chọn mở như hộp thoại (200ms); không vòng lặp ngoài chỉ báo trực tiếp |
| Đại diện | critique 4.8, audit B | Thanh `ActionBar` của wizard; gộp `dark` với `primary`; chuyển bước không trượt ngang, chỉ đổi nội dung |
| Staff, Kỹ thuật, Admin | critique 3, 4.1 đến 4.7; audit D đến G | Lớp hover/nhấn và token mục 4.2, 4.6, 4.7. Không gì chuyển động khi cuộn |

---

## 6. Lộ trình hợp nhất

Đợt (audit) và G (critique) gộp vào một dãy P. Mỗi P có thể tách thành nhiều PR theo khu vực.

| P | Nội dung | Gồm | Phụ thuộc | Nghiệm thu |
|---|---|---|---|---|
| **P0** | Quyết định | G0, cùng các câu ở mục 7 | Không | `web/AGENTS.md` khớp quyết định (màu, eyebrow, ngữ pháp thao tác, loại trang công khai, token chuyển động) |
| **P1** | Nền an toàn và form | Đợt 1 (đã xong), Đợt 2 | Không | Như audit |
| **P2** | Gỡ chuyển động trái luật trên trang công khai | Toàn bộ dòng "Gỡ" và "Xóa" ở mục 4.9; hero còn 1.1 giây; `gsap.matchMedia()` | **Không cần chờ P0** | Không còn `lenis` trong `package.json`; không còn `data-reveal`; không `back.*`; test giảm chuyển động cho thấy mọi nội dung hiện; ảnh chụp 1440 và 390 |
| **P3** | Primitive và token | G1; Đợt 4 A6, A7, A13; token chuyển động mục 4.2; lớp hover/nhấn mục 4.6 | P0 | Như critique G1, cộng một bài test cho focus ring và hover của nút |
| **P4** | Ngữ pháp thao tác và URL | G2 (a đến d); Đợt 3 | P3 | Như critique G2 và audit Đợt 3 |
| **P5** | Màn trọng tâm | G3 (Staff Tổng quan, Điều hành trực tiếp, Học sinh) | P4(c) | Render với backend thật, chụp đủ trạng thái |
| **P6** | Trang công khai làm lại | G4 cùng mục 3: (a) chữ và cấu trúc 8 màn; (b) moment `#quy-trinh`; (c) ảnh thật; (d) câu hỏi thường gặp | P0, P2; (c) cần ảnh từ buổi chạy thử; nên sau P5 để ảnh Học sinh là bản đã làm lại | Bảng kiểm dưới đây |
| **P7** | Đánh bóng | G5; phần còn lại của Đợt 4 | P4 | Rà ảnh chụp toàn bộ một lượt |

P2 có thể làm ngay. Nó chỉ gỡ đi, không cần quyết định thiết kế, và làm trang công khai yên hơn ngay lập tức.

### Bảng kiểm trang công khai (P6)

Chuyển từ checklist của taste-skill, kiểm thủ công trong trình duyệt và bằng test khi kiểm được:

- [ ] **Màn đầu:** gọi tên dịch vụ và người dùng; có một sự thật cứng; hero lấp đầy màn đầu một mình ở 1440, 1024, 820, 768 và 390; nút chính nằm trong hero.
- [ ] **Một section một màn:** mỗi section cao 1 hoặc 2 màn ở 1440×900; ở 768 và 390 không chồng lấn; h2 nằm trên cùng.
- [ ] **Lề bằng nhau:** mọi khối nằm trên lưới `.lp-ctn`; không cuộn ngang ở 320.
- [ ] **Hình luôn hiện:** ở mọi cỡ màn; 3D có ảnh tĩnh thay thế; không chú thích dưới ảnh; `alt` đầy đủ.
- [ ] **Chuyển động:**
  - hero xuất hiện một lần, khoảng 1.1 giây;
  - đúng một moment;
  - không gì khác chuyển động khi cuộn;
  - giảm chuyển động thì mọi thứ đứng ở trạng thái cuối và không gì bị ẩn;
  - mọi nút, liên kết và thẻ có liên kết phản hồi khi hover.
- [ ] **Một hệ thống:** một kiểu nút chính, một kiểu nút phụ, một kiểu thẻ, một kiểu liên kết, một thang bo góc, một màu nhấn.
- [ ] **Chữ:** tối đa 2 nút ở hero; tối đa 10 nhãn khác nhau trên trang; không "Tìm hiểu", "Khám phá thêm"; không chữ in hoa giãn chữ; 60 đến 80 chữ mỗi màn.
- [ ] **Truy cập:**
  - skip link được Tab tới đầu tiên;
  - focus ring hiện ngay;
  - tiêu đề không nhảy bậc;
  - vùng chạm 44px;
  - tương phản chữ 4.5:1.
- [ ] **Nhanh:** tối đa 4 WebGL context; CLS bằng 0; Lighthouse không tụt.
- [ ] **Mắt:** đặt cạnh ảnh chụp figma.com và x.ai, trang đọc như một trang công ty chuyên nghiệp; nheo mắt mỗi màn thấy đúng một khối nổi nhất.

---

## 7. Cần chủ dự án quyết

Sáu câu ở critique mục 8 vẫn mở. Thêm các câu sau, đều thuộc P0:

1. **Loại trang công khai là "tech".** Nghĩa là được một hiệu ứng 3D và một moment cuộn. Đồng ý không?
2. **Hành động chính của trang công khai.** "Đăng ký đoàn tham quan" (dẫn tới đăng nhập Đại diện) hay "Đăng nhập đại diện" như CTA hiện tại? Phụ thuộc việc tài khoản Đại diện được cấp trước hay trường tự yêu cầu được.
3. **Sự thật cứng ở màn đầu.** Một con số hoặc địa điểm đã xác nhận, ví dụ số điểm dừng của Route đang dùng, thời lượng một Tour, tên campus. Không có thì không in con số nào.
4. **Bỏ Lenis.** Cuộn sẽ về cảm giác gốc của trình duyệt, nhanh và thẳng hơn. Đồng ý không?
5. **Bỏ màu lime `#d6f18d`** để trang chỉ còn một màu nhấn.

---

## 8. Nguồn

| Nguồn | Phần đã dùng |
|---|---|
| [taste-skill](https://github.com/Leonxlnx/taste-skill) (`SKILL.md`, `references/motion.md`, `moments.md`, `layout-v4.md`, `sections.md`, `copy.md`, `system.md`, `library/type.json`) | Mục 2, 3, 4.1, 4.2, 4.6, bảng kiểm P6 |
| [gsap-skills](https://github.com/greensock/gsap-skills) (`gsap-react`, `gsap-core`, `gsap-scrolltrigger`, `gsap-performance`, `gsap-plugins`) | Mục 4.3 đến 4.5, 4.8 |
| [design-critique](https://github.com/anthropics/knowledge-work-plugins/blob/main/design/skills/design-critique/SKILL.md), [scroll-craft](https://github.com/nateherkai/scroll-craft) | Qua `design-critique-2026-12-02.md` |
| [Web Interface Guidelines](https://github.com/vercel-labs/agent-skills/tree/main/skills/web-design-guidelines) | Qua `ui-guidelines-audit-2026-12-02.md` |
| Các trang tham khảo (Linear, Fuselab, AMR monitoring, WMU, UA Little Rock) | Qua critique mục 6 |
