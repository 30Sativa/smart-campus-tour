# Contributing

## Trước khi push

Không chạy full suite ở máy local; full suite là việc của CI (`backend-verify`,
`web-verify`, `robot-verify`). Trước khi push chỉ chạy phần liên quan tới file đã sửa:

- **web** (trong `web/`):

  ```bash
  npm run typecheck && npm run lint && npx vitest run <các file test liên quan> --maxWorkers=2
  ```

- **backend** (trong `backend/`): build với `-warnaserror`, rồi chỉ UnitTests của
  namespace liên quan. Không chạy IntegrationTests local: không có SQL Server thì
  các test SQL chỉ báo SKIPPED.

  ```bash
  dotnet build SmartCampus.slnx -warnaserror
  dotnet test tests/SmartCampus.UnitTests --filter "FullyQualifiedName~<namespace liên quan>"
  ```

- **robot**: chỉ `pytest` đúng module đã sửa, ví dụ
  `python3 -m pytest -q robot/tools/route_test`.

Không chạy test ở nhiều worktree cùng lúc: chạy tuần tự từng nhánh, để các lần
chạy không giành CPU của nhau và không sinh lỗi timeout giả.

`scripts/verify` (hoặc `<thư mục>/scripts/verify`) vẫn là cổng kiểm đầy đủ; CI chạy
đúng các script đó, chia thành các job song song.
