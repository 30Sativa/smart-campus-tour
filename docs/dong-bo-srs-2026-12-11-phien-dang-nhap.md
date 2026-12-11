# Đồng bộ Report 3 / Report 5: luật phiên đăng nhập tài khoản (11/12/2026)

Gửi người làm Report 3 (SRS) và Report 5 (kiểm thử). Quyết định của chủ dự án ngày 11/12/2026.

## Report 3 (BR về phiên đăng nhập tài khoản)

- **Thay luật cũ (1 phiên/tài khoản, 16/11/2026):** Mỗi tài khoản được giữ tối đa **3 refresh token sống cùng lúc** (laptop + điện thoại + 1 dự phòng). Lý do nghiệp vụ: Technical Staff bấm "Chạy tới điểm" trên laptop rồi cầm điện thoại đi theo robot xác nhận tại chỗ bằng cùng tài khoản.
- **Thu hồi khi vượt ngưỡng:** Khi đăng nhập lần thứ 4 (trên cùng tài khoản đang có 3 refresh token chưa thu hồi và chưa hết hạn), hệ thống thu hồi refresh token **cũ nhất** (theo `CreatedAt`, sau đó `Id`) dưới khóa `User`. Thiết bị cũ vẫn dùng được access token JWT đã cấp tối đa 15 phút, sau đó refresh trả 401.
- **Đăng xuất một thiết bị:** `POST /api/auth/logout` chỉ thu hồi refresh token của cookie hiện tại; các thiết bị khác vẫn giữ phiên.
- **Đăng xuất mọi thiết bị:** Thêm `POST /api/auth/logout-all` (yêu cầu JWT hợp lệ + origin được phép) thu hồi toàn bộ refresh token chưa thu hồi của tài khoản hiện tại và xóa cookie. Trên web đặt mục **"Đăng xuất mọi thiết bị"** trong menu tài khoản của cả 4 console (`Technical`, `Staff`, `Admin`, `Representative`).
- **Cookie refresh:** `campustour.refresh` (`HttpOnly`, `Secure`, `Path=/api/auth`, `SameSite=Lax` khi `Sec-Fetch-Site` là `same-site`/`same-origin`, `SameSite=None` trong trường hợp khác). Request `/api/auth/refresh` không kèm cookie trả 401 và không gửi `Set-Cookie` để tránh race xóa cookie của lượt đăng nhập song song.
- **Không đổi:** thời hạn access token 15 phút, refresh token 7 ngày, không rotate refresh token khi làm mới, và khóa tài khoản / đặt lại mật khẩu / đổi mật khẩu vẫn thu hồi toàn bộ refresh token.

## Report 5: các test tự động

Backend (`backend/tests/SmartCampus.IntegrationTests/`):

| File | Test | Kiểm |
|---|---|---|
| `AuthSessionRefreshTests.cs` | `RefreshAfter16Minutes_ReplacesExpired15MinuteAccessTokenWithValidNewToken` | Access token 15 phút hết hạn sau 16 phút, refresh trả token mới hạn `T0 + 31m` |
| `AuthSessionRefreshTests.cs` | `TwoDevices_BothRefreshAfter16Minutes_AndStillWork` | 2 thiết bị cùng đăng nhập, cả hai F5/refresh sau 16 phút đều còn đăng nhập |
| `AuthSessionRefreshTests.cs` | `FourthLogin_RevokesOldestSession_WhileSessions2To4StayValid` | Đăng nhập thứ 4 thu hồi phiên 1 (401); phiên 2, 3, 4 vẫn refresh được |
| `AuthSessionRefreshTests.cs` | `Logout_RevokesOnlyCurrentSession_WhileLogoutAll_RevokesEverySession` | Logout chỉ thu hồi phiên hiện tại; LogoutAll thu hồi mọi phiên còn lại |
| `TechnicalStaffAccountTests.cs` | `Login_KeepsUpToThreeRefreshTokens_AndFourthRevokesTheOldest` | Giữ tối đa 3 refresh token sống, lần thứ 4 thu hồi phiên đầu |
| `AccountConcurrencyTests.cs` | `FourthLogin_RevokesOnlyTheOldestSessionsRefreshToken` | SQL Server thật: 4 login liên tiếp còn 3 token sống, token đầu bị thu hồi |
| `AuthEndpointTests.cs` | `LoginRefreshAndLogout_UseHashedRefreshCookieAndSignedShortLivedAccessToken` | HTTP: refresh không cookie không gửi `Set-Cookie`; `same-site` đặt `SameSite=Lax`; `POST /api/auth/logout-all` trả 401 khi ẩn danh và 204 + thu hồi cả 2 thiết bị khi có JWT |

Frontend (`web/src/`):

| File | Test | Kiểm |
|---|---|---|
| `api/client.test.ts` | `waits for an in-flight bootstrap refresh before posting login` | `login()` chờ bootstrap refresh xong để tránh race xóa cookie |
| `api/client.test.ts` | `restores the session on reload using the refresh endpoint with credentials included` | Reload gọi `/api/auth/refresh` kèm `credentials: 'include'` |
| `auth/use-logout.test.tsx` | `calls /api/auth/logout-all with credentials and clears local auth` | Hook `useLogoutAll()` gọi đúng endpoint, xóa state cục bộ, chuyển về `/` |
| `components/ui/ConsoleHeader.test.tsx` | `invokes single-device logout and logout-all separately` | Menu tài khoản gọi tách biệt `"Đăng xuất"` và `"Đăng xuất mọi thiết bị"` |
