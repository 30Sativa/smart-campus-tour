/*
CAMPUS TOUR DT-AMR — DATABASE SCHEMA SNAPSHOT v1.17

Additive Database First baseline: backend/database/smart-campus-tour-schema-v1.3.sql
Decision: docs/decisions/0026-row-level-registration-and-email-change.md
Nguồn nghiệp vụ hiện hành:
- docs/requirements/campus-tour-scope.md
- docs/decisions/0009-review-1-tour-business-scope.md
- docs/decisions/0010-personal-access-code-entry.md
- docs/decisions/0011-student-data-use-for-tour.md
- docs/decisions/0026-row-level-registration-and-email-change.md

Mục tiêu của v1.1:
- Thay flow group-code + matching tên/lớp bằng invitation + mã truy cập + browser session.
- Hỗ trợ dòng Excel cá nhân / điểm xem chung.
- Hỗ trợ nhánh đã chuẩn bị, bật theo Tour và yêu cầu đổi nhánh có Staff quyết định.
- Khép kín release robot sau End Early/lỗi và giữ audit đủ để debug.
- Giữ dữ liệu học sinh trong phạm vi đăng ký/lời mời/thống kê Tour; không CRM/tuyển sinh.

Đây là FULL SNAPSHOT tạo mới database trống, KHÔNG phải migration từ v1.3.
Giữ các snapshot cũ và patch upgrade riêng để đối chiếu; không ghi đè file cũ.

Bản này chốt TABLE / COLUMN / PK / FK, UNIQUE/index và thuộc tính IDENTITY/ROWVERSION theo ADR-0012.
Schema v1.3 adds immutable fixed-route revisions and manual whole-route test evidence. Schema v1.2 added explicit CHECK constraints for the new map/POI records; the
older v1.1 business status values remain validated by their existing use cases.
Required values without SQL defaults must still be supplied by callers.
PK tự tạo unique clustered index trong SQL Server; các index nghiệp vụ bổ sung nằm cuối file.
- v1.2 adds versioned ROS map packages, manual deployment records, POI proposal
  revisions, submission receipts and per-revision technical verification evidence
  under ADR-0021. Existing v1.1 tables and rows remain represented.
- v1.15 requires a non-NULL matching Outcome for terminal robot commands (ADR-0044).
- v1.16 adds TourScheduleBlocks: Admin closes a campus day or one shift of it (docs/lich-tour-theo-ca.md §5).
- v1.17 lets the system release a Tour robot hold without a user (ADR-0047: auto-cancel of a Tour not started in its window).
- v1.14 adds RobotCommands (persisted robot command lifecycle, ADR-0042) and the
  versioned stop columns Tours.CurrentRevisionStopId/LastArrivedRevisionStopId (ADR-0043).
Comment mô tả ý nghĩa dự kiến; không thay thế constraint hoặc validation đã triển khai.
*/


-- SET options cần cho filtered indexes, áp dụng cả connection thực hiện DML.
SET ANSI_NULLS ON;
SET QUOTED_IDENTIFIER ON;
SET ANSI_PADDING ON;
SET ANSI_WARNINGS ON;
SET ARITHABORT ON;
SET CONCAT_NULL_YIELDS_NULL ON;
SET NUMERIC_ROUNDABORT OFF;
GO

-- 01. Users — Tài khoản Admin, Staff và đại diện trường. Student không có account riêng.
CREATE TABLE dbo.Users
(
    Id                       UNIQUEIDENTIFIER          NOT NULL, -- Khóa chính GUID của bản ghi; ứng dụng cấp khi INSERT vì chưa có DEFAULT.
    Username                 NVARCHAR(100)             NOT NULL, -- Tên đăng nhập của Admin, Staff hoặc đại diện trường.
    NormalizedUsername       NVARCHAR(100)             NOT NULL, -- Tên đăng nhập đã chuẩn hóa; UNIQUE ngăn trùng theo collation của DB.
    PasswordHash             NVARCHAR(MAX)             NOT NULL, -- Mật khẩu đã băm; không lưu mật khẩu gốc.
    FullName                 NVARCHAR(150)             NOT NULL, -- Họ tên hiển thị.
    IsActive                 BIT                       NOT NULL, -- Cho phép sử dụng account; tắt không xóa lịch sử.
    CreatedAt                DATETIMEOFFSET(3)         NOT NULL, -- Thời điểm tạo bản ghi, lưu UTC (+00:00); ứng dụng phải cấp vì chưa có DEFAULT.
    UpdatedAt                DATETIMEOFFSET(3)         NULL,     -- Thời điểm cập nhật gần nhất, UTC; NULL khi chưa cập nhật.

    CONSTRAINT UQ_Users_NormalizedUsername UNIQUE (NormalizedUsername),
    CONSTRAINT PK_Users PRIMARY KEY (Id)
);
GO


-- 02. UserRoles — V1 auth yêu cầu đúng một role được hỗ trợ trên mỗi account; PK ghép hiện có giữ nguyên.
CREATE TABLE dbo.UserRoles
(
    UserId                   UNIQUEIDENTIFIER          NOT NULL, -- Tham chiếu Users.Id.
    Role                     VARCHAR(32)               NOT NULL, -- ADMIN, STAFF, SCHOOL_REPRESENTATIVE.

    CONSTRAINT PK_UserRoles PRIMARY KEY (UserId, Role),
    CONSTRAINT FK_UserRoles_UserId FOREIGN KEY (UserId) REFERENCES dbo.Users(Id)
);
GO


-- 03. RefreshTokens — Refresh token cho account đăng nhập; không dùng cho Student invitation session.
CREATE TABLE dbo.RefreshTokens
(
    Id                       UNIQUEIDENTIFIER          NOT NULL, -- Khóa chính GUID của bản ghi; ứng dụng cấp khi INSERT vì chưa có DEFAULT.
    UserId                   UNIQUEIDENTIFIER          NOT NULL, -- FK tới Users.Id.
    TokenHash                BINARY(32)                NOT NULL, -- SHA-256 của refresh token; không lưu token gốc.
    ExpiresAt                DATETIMEOFFSET(3)         NOT NULL, -- Thời điểm hết hạn refresh token, UTC; quá hạn phải từ chối sử dụng.
    CreatedAt                DATETIMEOFFSET(3)         NOT NULL, -- Thời điểm tạo bản ghi, lưu UTC (+00:00); ứng dụng phải cấp vì chưa có DEFAULT.
    RevokedAt                DATETIMEOFFSET(3)         NULL,     -- Thời điểm thu hồi, UTC; NULL là chưa thu hồi, vẫn phải kiểm tra ExpiresAt.

    CONSTRAINT UQ_RefreshTokens_Token UNIQUE (TokenHash),
    CONSTRAINT PK_RefreshTokens PRIMARY KEY (Id),
    CONSTRAINT FK_RefreshTokens_UserId FOREIGN KEY (UserId) REFERENCES dbo.Users(Id)
);
GO


-- 04. Routes — Cấu hình hành trình do Admin CRUD quản lý (ADR-0017); không tự chứng nhận kiểm chứng vật lý.
CREATE TABLE dbo.Routes
(
    Id                       UNIQUEIDENTIFIER          NOT NULL, -- Khóa chính GUID của bản ghi; ứng dụng cấp khi INSERT vì chưa có DEFAULT.
    Name                     NVARCHAR(150)             NOT NULL, -- Tên hiển thị; không dùng thay cho khóa định danh.
    Description              NVARCHAR(1000)            NULL,     -- Mô tả bổ sung; NULL nếu không có.
    MapKey                   NVARCHAR(100)             NOT NULL, -- Khóa bản đồ dùng diễn giải tọa độ; phải khớp map của robot, hiện không có bảng Maps để làm FK.
    MapFrame                 NVARCHAR(100)             NOT NULL, -- Tên frame tọa độ, ví dụ map; phải khớp ngữ cảnh bản đồ và contract robot.
    StartX                   DECIMAL(10,4)             NOT NULL, -- Tọa độ X điểm bắt đầu, đơn vị mét trong MapKey/MapFrame.
    StartY                   DECIMAL(10,4)             NOT NULL, -- Tọa độ Y điểm bắt đầu, đơn vị mét trong MapKey/MapFrame.
    StartYaw                 DECIMAL(9,6)              NOT NULL, -- Góc hướng thân tại điểm bắt đầu, radian; không phải góc camera.
    EndMode                  VARCHAR(20)               NOT NULL, -- LAST_POI: kết thúc tại POI cuối; POSE: dùng bộ EndX/EndY/EndYaw.
    EndX                     DECIMAL(10,4)             NULL,     -- Tọa độ X điểm kết thúc, mét; cần có khi EndMode = POSE.
    EndY                     DECIMAL(10,4)             NULL,     -- Tọa độ Y điểm kết thúc, mét; cần có khi EndMode = POSE.
    EndYaw                   DECIMAL(9,6)              NULL,     -- Góc hướng thân tại điểm kết thúc, radian; cần có khi EndMode = POSE.
    IsActive                 BIT                       NOT NULL, -- Cho phép dùng cấu hình cho lựa chọn mới; tắt không xóa bản ghi hay lịch sử.
    CreatedAt                DATETIMEOFFSET(3)         NOT NULL, -- Thời điểm tạo bản ghi, lưu UTC (+00:00); ứng dụng phải cấp vì chưa có DEFAULT.
    UpdatedAt                DATETIMEOFFSET(3)         NULL,     -- Thời điểm cập nhật gần nhất, UTC; NULL khi chưa cập nhật.

    CONSTRAINT PK_Routes PRIMARY KEY (Id)
);
GO


-- 05. Pois — Điểm tham quan, pose đích và nội dung trình bày.
CREATE TABLE dbo.Pois
(
    Id                       UNIQUEIDENTIFIER          NOT NULL, -- Khóa chính GUID của bản ghi; ứng dụng cấp khi INSERT vì chưa có DEFAULT.
    Name                     NVARCHAR(150)             NOT NULL, -- Tên hiển thị; không dùng thay cho khóa định danh.
    Description              NVARCHAR(2000)            NULL,     -- Mô tả bổ sung; NULL nếu không có.
    MapKey                   NVARCHAR(100)             NOT NULL, -- Khóa bản đồ dùng diễn giải tọa độ; phải khớp map của robot, hiện không có bảng Maps để làm FK.
    MapFrame                 NVARCHAR(100)             NOT NULL, -- Tên frame tọa độ, ví dụ map; phải khớp ngữ cảnh bản đồ và contract robot.
    X                        DECIMAL(10,4)             NOT NULL, -- Tọa độ X đích navigation tại POI, mét trong MapKey/MapFrame.
    Y                        DECIMAL(10,4)             NOT NULL, -- Tọa độ Y đích navigation tại POI, mét trong MapKey/MapFrame.
    Yaw                      DECIMAL(9,6)              NOT NULL, -- Góc hướng thân tại đích POI, radian; độc lập với preset đầu/camera.
    NarrationText            NVARCHAR(MAX)             NULL,     -- Nội dung thuyết minh đã chuẩn bị; NULL khi chưa cấu hình, cần kiểm tra trước READY.
    AudioUrl                 NVARCHAR(1000)            NULL,     -- Địa chỉ asset audio thuyết minh chuẩn bị sẵn; NULL khi chưa có.
    NarrationSeconds         INT                       NULL,     -- Thời lượng audio thuyết minh, giây; dùng đối chiếu dwell trước READY.
    FallbackVideoUrl         NVARCHAR(1000)            NULL,     -- Video ghi sẵn theo POI nếu có.
    IsActive                 BIT                       NOT NULL, -- Cho phép dùng cấu hình cho lựa chọn mới; tắt không xóa bản ghi hay lịch sử.
    CreatedAt                DATETIMEOFFSET(3)         NOT NULL, -- Thời điểm tạo bản ghi, lưu UTC (+00:00); ứng dụng phải cấp vì chưa có DEFAULT.
    UpdatedAt                DATETIMEOFFSET(3)         NULL,     -- Thời điểm cập nhật gần nhất, UTC; NULL khi chưa cập nhật.
    RowVersion               ROWVERSION                NOT NULL, -- Token cạnh tranh do SQL Server cấp; ngăn ghi đè cập nhật POI.

    CONSTRAINT PK_Pois PRIMARY KEY (Id)
);
GO


-- 06. RouteStops — Thứ tự POI, dwell và chuỗi góc quan sát của một Route.
CREATE TABLE dbo.RouteStops
(
    Id                       UNIQUEIDENTIFIER          NOT NULL, -- Khóa chính GUID của bản ghi; ứng dụng cấp khi INSERT vì chưa có DEFAULT.
    RouteId                  UNIQUEIDENTIFIER          NOT NULL, -- FK tới Routes.Id.
    PoiId                    UNIQUEIDENTIFIER          NOT NULL, -- FK tới Pois.Id.
    StopOrder                INT                       NOT NULL, -- Thứ tự điểm dừng trong Route, bắt đầu từ 1; UNIQUE(RouteId, StopOrder).
    DwellSeconds             INT                       NOT NULL, -- Thời gian quan sát cố định theo Route, giây; Admin CRUD trước khi có tham chiếu, kỹ thuật kiểm chứng; không chỉnh riêng theo Tour (ADR-0017).
    HeadStepsJson            NVARCHAR(MAX)             NOT NULL, -- Chuỗi preset đầu và thời gian giữ, ví dụ [{"preset":"RIGHT","holdSeconds":35}]; chưa có CHECK JSON.

    CONSTRAINT UQ_RouteStops_Order UNIQUE (RouteId, StopOrder),
    CONSTRAINT PK_RouteStops PRIMARY KEY (Id),
    CONSTRAINT FK_RouteStops_RouteId FOREIGN KEY (RouteId) REFERENCES dbo.Routes(Id),
    CONSTRAINT FK_RouteStops_PoiId FOREIGN KEY (PoiId) REFERENCES dbo.Pois(Id)
);
GO


-- 07. RouteVariants — Nhánh đã chuẩn bị: tại một stop của route gốc có thể chuyển sang route biến thể.
-- Route biến thể là một Route hoàn chỉnh đã được kiểm chứng; backend phải bảo đảm hai route khớp ngữ cảnh/map
-- và điểm phân nhánh tương ứng trước khi cho phép dùng.
CREATE TABLE dbo.RouteVariants
(
    Id                       UNIQUEIDENTIFIER          NOT NULL, -- Khóa chính GUID của bản ghi; ứng dụng cấp khi INSERT vì chưa có DEFAULT.
    BaseRouteId              UNIQUEIDENTIFIER          NOT NULL, -- FK tới Routes.Id; tuyến gốc có điểm cho phép chọn nhánh.
    BranchPointRouteStopId   UNIQUEIDENTIFIER          NOT NULL, -- FK tới RouteStops.Id; cần thuộc BaseRouteId, FK hiện tại chưa ràng buộc cặp này.
    VariantRouteId           UNIQUEIDENTIFIER          NOT NULL, -- FK tới Routes.Id; tuyến hoàn chỉnh sẽ có hiệu lực khi nhánh được Accept.
    VariantBranchStopId      UNIQUEIDENTIFIER          NOT NULL, -- FK tới RouteStops.Id; cần thuộc VariantRouteId và tương ứng điểm phân nhánh, chưa được FK kép bảo đảm.
    Name                     NVARCHAR(150)             NOT NULL, -- Tên hiển thị; không dùng thay cho khóa định danh.
    Description              NVARCHAR(1000)            NULL,     -- Mô tả bổ sung; NULL nếu không có.
    IsActive                 BIT                       NOT NULL, -- Cho phép dùng cấu hình cho lựa chọn mới; tắt không xóa bản ghi hay lịch sử.
    CreatedAt                DATETIMEOFFSET(3)         NOT NULL, -- Thời điểm tạo bản ghi, lưu UTC (+00:00); ứng dụng phải cấp vì chưa có DEFAULT.
    UpdatedAt                DATETIMEOFFSET(3)         NULL,     -- Thời điểm cập nhật gần nhất, UTC; NULL khi chưa cập nhật.

    CONSTRAINT PK_RouteVariants PRIMARY KEY (Id),
    CONSTRAINT FK_RouteVariants_BaseRouteId FOREIGN KEY (BaseRouteId) REFERENCES dbo.Routes(Id),
    CONSTRAINT FK_RouteVariants_BranchPointRouteStopId FOREIGN KEY (BranchPointRouteStopId) REFERENCES dbo.RouteStops(Id),
    CONSTRAINT FK_RouteVariants_VariantRouteId FOREIGN KEY (VariantRouteId) REFERENCES dbo.Routes(Id),
    CONSTRAINT FK_RouteVariants_VariantBranchStopId FOREIGN KEY (VariantBranchStopId) REFERENCES dbo.RouteStops(Id)
);
GO


-- 08. Robots — Physical/Gazebo/Emulator và quyền giữ Tour hiện tại.
CREATE TABLE dbo.Robots
(
    Id                       UNIQUEIDENTIFIER          NOT NULL, -- Khóa chính GUID của bản ghi; ứng dụng cấp khi INSERT vì chưa có DEFAULT.
    RobotCode                NVARCHAR(100)             NOT NULL, -- Mã robot duy nhất dùng trên contract fleet, ví dụ robot_01; khác Id GUID nội bộ.
    SourceType               VARCHAR(20)               NOT NULL, -- PHYSICAL, GAZEBO, EMULATOR.
    DisplayName              NVARCHAR(150)             NULL,     -- Tên robot hiển thị trên dashboard; NULL nếu dùng RobotCode.
    CredentialHash           VARBINARY(256)            NULL,     -- SHA-256 của khóa Fleet Sync đang hiệu lực; NULL khi chưa cấp/đã thu hồi.
    CredentialIssuedAt       DATETIMEOFFSET(3)         NULL,     -- Lần cấp gần nhất; NULL với hash legacy chưa có metadata.
    CredentialIssuedByUserId UNIQUEIDENTIFIER          NULL,     -- NULL khi cấp bằng CLI hoặc metadata legacy.
    CredentialHint           NVARCHAR(4)                NULL,     -- Bốn ký tự cuối để nhận diện; không phải khóa.
    CredentialRevokedAt      DATETIMEOFFSET(3)         NULL,     -- Lần thu hồi hiện tại, NULL khi chưa thu hồi/sau lần cấp mới.
    CredentialRevokedByUserId UNIQUEIDENTIFIER         NULL,     -- Actor TechnicalStaff/Admin thu hồi.
    FirstAcceptedSyncAt      DATETIMEOFFSET(3)         NULL,     -- BE time của báo cáo Fleet Sync mới đầu tiên được chấp nhận trong đợt cấp khóa hiện tại.
    FirstAcceptedMapKey      NVARCHAR(100)             NULL,     -- MapKey của báo cáo Fleet Sync đầu tiên được chấp nhận trong đợt cấp khóa hiện tại.
    FirstAcceptedFrameId     NVARCHAR(100)             NULL,     -- FrameId của báo cáo Fleet Sync đầu tiên được chấp nhận trong đợt cấp khóa hiện tại.
    AssignedMapVersionId    UNIQUEIDENTIFIER          NULL,     -- Phiên bản map được TechnicalStaff gán cho robot; NULL nếu chưa gán.
    AssignedAreaKey NVARCHAR(100) NULL,
    MapAssignedAt           DATETIMEOFFSET(3)         NULL,     -- Lần gán gần nhất; NULL khi chưa gán.
    MapAssignedByUserId     UNIQUEIDENTIFIER          NULL,     -- TechnicalStaff thực hiện lần gán gần nhất.
    IsDispatchEnabled        BIT                       NOT NULL, -- Cho phép xét robot khi chọn phân công; TRUE không thay thế kiểm tra readiness/NeedsInspection.
    NeedsInspection          BIT                       NOT NULL, -- TRUE sau lỗi/End Early cho tới khi Staff xác nhận và backend release hợp lệ.
    CurrentTourId            UNIQUEIDENTIFIER          NULL,     -- FK tới Tours.Id; Tour đang giữ robot, kể cả sau End Early cho đến release hợp lệ.
    LastAssignedAt           DATETIMEOFFSET(3)         NULL,     -- Thời điểm phân công gần nhất, UTC; NULL nếu chưa từng được phân công.
    CreatedAt                DATETIMEOFFSET(3)         NOT NULL, -- Thời điểm tạo bản ghi, lưu UTC (+00:00); ứng dụng phải cấp vì chưa có DEFAULT.
    UpdatedAt                DATETIMEOFFSET(3)         NULL,     -- Thời điểm cập nhật gần nhất, UTC; NULL khi chưa cập nhật.
    RowVersion               ROWVERSION                NOT NULL, -- Token nhị phân 8 byte do SQL Server tự đổi khi ghi; dùng phát hiện cập nhật cạnh tranh, không phải thời gian.

    CONSTRAINT UQ_Robots_RobotCode UNIQUE (RobotCode),
    CONSTRAINT CK_Robots_CredentialIssueMetadata CHECK
        ((CredentialIssuedAt IS NULL AND CredentialHint IS NULL) OR
         (CredentialIssuedAt IS NOT NULL AND CredentialHint IS NOT NULL)),
    CONSTRAINT CK_Robots_CredentialRevocationMetadata CHECK
        ((CredentialRevokedAt IS NULL AND CredentialRevokedByUserId IS NULL) OR
         (CredentialRevokedAt IS NOT NULL AND CredentialRevokedByUserId IS NOT NULL AND CredentialHash IS NULL)),
    CONSTRAINT FK_Robots_CredentialIssuedByUserId FOREIGN KEY (CredentialIssuedByUserId) REFERENCES dbo.Users(Id),
    CONSTRAINT FK_Robots_MapAssignedByUserId FOREIGN KEY (MapAssignedByUserId) REFERENCES dbo.Users(Id),
    CONSTRAINT FK_Robots_CredentialRevokedByUserId FOREIGN KEY (CredentialRevokedByUserId) REFERENCES dbo.Users(Id),
    DeactivatedAt DATETIMEOFFSET(3) NULL,
    DeactivatedByUserId UNIQUEIDENTIFIER NULL,
    DeactivationReason NVARCHAR(500) NULL,
    LastHostId NVARCHAR(32) NULL,
    LastHostname NVARCHAR(128) NULL,
    HostSeenAt DATETIMEOFFSET(3) NULL,
    HostMovedToRobotId UNIQUEIDENTIFIER NULL,
    HostMovedAt DATETIMEOFFSET(3) NULL,
    NavActive BIT NOT NULL CONSTRAINT DF_Robots_NavActive DEFAULT (0),
    NavChangedAt DATETIMEOFFSET(3) NULL,
    LastNavErrorCode NVARCHAR(100) NULL,
    LastNavErrorMessage NVARCHAR(2000) NULL,
    LastNavErrorAt DATETIMEOFFSET(3) NULL,
    LastInitialPoseAt DATETIMEOFFSET(3) NULL, -- Lúc AMCL xác nhận lần đặt vị trí ban đầu gần nhất.
    LastSavedPoseJson        NVARCHAR(400)             NULL,     -- v1.40 (ADR-0100): vị trí cuối robot tự lưu khi đang dẫn đường {x,y,yawDeg,mapVersionId,savedAt}; chỉ để web hỏi "Dùng lại", không tự gửi.
    LastSavedPoseAt          DATETIMEOFFSET(3)         NULL,     -- v1.40: savedAt của vị trí đó (giờ robot, UTC); NULL cùng LastSavedPoseJson. Xóa khi đổi bản đồ.
    BridgeCommit             VARCHAR(40)               NULL,     -- v1.33 (ADR-0096 bridge version): git sha rút gọn (hex thường, 7..40 ký tự) của runtime fleet_bridge robot báo gần nhất; NULL khi chưa báo.
    BridgeBuild              INT                       NULL,     -- v1.33: số commit kể từ tag robot-baseline-20261102 dọc main (từ git describe), tăng dần; NULL khi không xác định.
    BridgeSeenAt             DATETIMEOFFSET(3)         NULL,     -- v1.33: giờ server lần đầu nhận cặp commit/build này; chỉ ghi khi cặp đổi.
    ConfigVersion            INT                       NOT NULL CONSTRAINT DF_Robots_ConfigVersion DEFAULT (1), -- v1.42 (ADR-0104): tăng 1 mỗi lần đổi cấu hình (bản đồ, khóa, tên, ngừng/dùng lại, dispatch, trả kiểm tra); telemetry không ghi. Web gửi kèm để chống ghi đè thay cho RowVersion.
    CONSTRAINT CK_Robots_ConfigVersion CHECK (ConfigVersion >= 1),
    CONSTRAINT FK_Robots_HostMovedToRobotId FOREIGN KEY (HostMovedToRobotId) REFERENCES dbo.Robots(Id),
    CONSTRAINT CK_Robots_HostMoved_Complete CHECK
        ((HostMovedToRobotId IS NULL AND HostMovedAt IS NULL)
         OR (HostMovedToRobotId IS NOT NULL AND HostMovedAt IS NOT NULL AND HostMovedToRobotId <> Id)),
    CONSTRAINT CK_Robots_AssignedArea_Complete CHECK
        ((AssignedMapVersionId IS NULL AND AssignedAreaKey IS NULL) OR (AssignedMapVersionId IS NOT NULL AND AssignedAreaKey IS NOT NULL)),
    CONSTRAINT CK_Robots_Deactivation_Complete CHECK
        ((DeactivatedAt IS NULL AND DeactivatedByUserId IS NULL AND DeactivationReason IS NULL)
         OR (DeactivatedAt IS NOT NULL AND DeactivatedByUserId IS NOT NULL AND DeactivationReason IS NOT NULL)),
    CONSTRAINT CK_Robots_MapAssignment_Complete CHECK
        ((AssignedMapVersionId IS NULL AND MapAssignedAt IS NULL AND MapAssignedByUserId IS NULL) OR
         (AssignedMapVersionId IS NOT NULL AND MapAssignedAt IS NOT NULL AND MapAssignedByUserId IS NOT NULL)),
    -- v1.29 (ADR-0092): a command poll with the current key confirms the connection of a robot without a map, so
    -- FirstAcceptedSyncAt may be set before any Fleet Sync report gives FirstAcceptedMapKey/FrameId.
    CONSTRAINT CK_Robots_FirstAcceptedSync_Complete CHECK
        ((FirstAcceptedMapKey IS NULL AND FirstAcceptedFrameId IS NULL) OR
         (FirstAcceptedSyncAt IS NOT NULL AND FirstAcceptedMapKey IS NOT NULL AND FirstAcceptedFrameId IS NOT NULL)),
    -- v1.33 (ADR-0096 bridge version): commit/build/seen-at are reported together; build is optional.
    CONSTRAINT CK_Robots_BridgeVersion CHECK
        ((BridgeCommit IS NULL AND BridgeBuild IS NULL AND BridgeSeenAt IS NULL) OR
         (BridgeCommit IS NOT NULL AND LEN(BridgeCommit) BETWEEN 7 AND 40 AND DATALENGTH(BridgeCommit) = LEN(BridgeCommit)
          AND BridgeCommit COLLATE Latin1_General_BIN2 NOT LIKE '%[^0-9a-f]%'
          AND (BridgeBuild IS NULL OR BridgeBuild >= 0) AND BridgeSeenAt IS NOT NULL)),
    CONSTRAINT PK_Robots PRIMARY KEY (Id)
);
GO


CREATE INDEX IX_Robots_AssignedMapVersionId ON dbo.Robots(AssignedMapVersionId) WHERE AssignedMapVersionId IS NOT NULL;
GO
CREATE INDEX IX_Robots_LastHostId ON dbo.Robots(LastHostId) WHERE LastHostId IS NOT NULL;
GO

-- 09. Tours — Buổi tham quan và tiến độ vận hành; mỗi Tour chạy một lần.
CREATE TABLE dbo.Tours
(
    Id                       UNIQUEIDENTIFIER          NOT NULL, -- Khóa chính GUID của bản ghi; ứng dụng cấp khi INSERT vì chưa có DEFAULT.
    Name                     NVARCHAR(150)             NOT NULL, -- Tên hiển thị; không dùng thay cho khóa định danh.
    Description              NVARCHAR(1000)            NULL,     -- Mô tả bổ sung; NULL nếu không có.
    RouteId                  UNIQUEIDENTIFIER          NOT NULL, -- FK tới Routes.Id; tuyến cơ sở được khóa khi READY.
    ActiveRouteId            UNIQUEIDENTIFIER          NOT NULL, -- FK tới Routes.Id; ban đầu bằng RouteId, đổi sang tuyến biến thể khi nhánh được Accept.
    ScheduledStartAt         DATETIMEOFFSET(3)         NOT NULL, -- Giờ công bố của buổi, UTC; Staff không được Start trước mốc này.
    State                    VARCHAR(20)               NOT NULL, -- SCHEDULED, READY, RUNNING, COMPLETED, CANCELLED.
    AssignedRobotId          UNIQUEIDENTIFIER          NULL,     -- FK tới Robots.Id; NULL trước phân công, giữ ID sau kết thúc để truy vết, không đồng nghĩa robot còn bị giữ.
    OperationalStatus        VARCHAR(30)               NULL,     -- RUNNING: NORMAL hoặc NEEDS_ASSISTANCE.
    AssistanceReason         VARCHAR(100)              NULL,     -- Mã nguyên nhân cần hỗ trợ dùng cho logic; NULL khi không có, không phải mô tả tiếng Việt tự do.
    CurrentStep              VARCHAR(30)               NULL,     -- INITIALIZING, NAVIGATING, PREPARING_VIEW, OBSERVING, RETURNING_FRONT, RETURNING_TO_END.
    CurrentLegId             UNIQUEIDENTIFIER          NULL,     -- GUID tương quan lần thực thi chặng hiện tại; không phải FK vì không có bảng Leg.
    CurrentLegKind           VARCHAR(30)               NULL,     -- TO_POI hoặc TO_END.
    CurrentRouteStopId       UNIQUEIDENTIFIER          NULL,     -- FK tới RouteStops.Id; stop hiện tại/đích trên ActiveRouteId, chuyển sang stop tương ứng sau Accept hợp lệ.
    LastArrivedRouteStopId   UNIQUEIDENTIFIER          NULL,     -- FK tới RouteStops.Id; arrival thực tế gần nhất, giữ stop tuyến cũ sau Accept cho tới arrival mới.
    CurrentStopVisitId       UNIQUEIDENTIFIER          NULL,     -- GUID của lượt xử lý POI hiện tại; phân biệt chạy lại cùng POI, không có bảng Visit để làm FK.
    StopVisitClosedAt        DATETIMEOFFSET(3)         NULL,     -- Thời điểm đóng lượt POI hiện tại, UTC; NULL khi chưa đóng/chưa có lượt, dùng cùng CurrentStopVisitId.
    CurrentHeadCommandId     UNIQUEIDENTIFIER          NULL,     -- GUID tương quan lần ra lệnh đầu/camera hiện tại; không phải FK tới bảng lệnh.
    IsHeld                   BIT                       NOT NULL, -- Giữ quan sát tại POI; không phải dừng khẩn cấp hay tạm dừng robot giữa chặng.
    DwellDeadlineAt          DATETIMEOFFSET(3)         NULL,     -- Mốc hết thời gian quan sát, UTC; NULL khi chưa đặt/không áp dụng, không tự khôi phục timer sau restart.
    FallbackVideoUrl         NVARCHAR(1000)            NULL,     -- Video tổng quan dự phòng nếu Tour dùng một video chung.
    StartedAt                DATETIMEOFFSET(3)         NULL,     -- Thời điểm buổi thực sự bắt đầu, UTC; NULL nếu chưa từng Start.
    EndedAt                  DATETIMEOFFSET(3)         NULL,     -- Thời điểm buổi chuyển COMPLETED/CANCELLED, UTC; không chứng minh robot đã dừng hoặc được release.
    EndReason                NVARCHAR(1000)            NULL,     -- Lý do kết thúc/hủy dạng mô tả; NULL khi chưa có, không dùng chuỗi tự do làm mã trạng thái.
    CreatedByUserId          UNIQUEIDENTIFIER          NOT NULL, -- FK tới Users.Id.
    CreatedAt                DATETIMEOFFSET(3)         NOT NULL, -- Thời điểm tạo bản ghi, lưu UTC (+00:00); ứng dụng phải cấp vì chưa có DEFAULT.
    UpdatedAt                DATETIMEOFFSET(3)         NULL,     -- Thời điểm cập nhật gần nhất, UTC; NULL khi chưa cập nhật.
    RowVersion               ROWVERSION                NOT NULL, -- Token nhị phân 8 byte do SQL Server tự đổi khi ghi; dùng phát hiện cập nhật cạnh tranh, không phải thời gian.

    CONSTRAINT PK_Tours PRIMARY KEY (Id),
    CONSTRAINT FK_Tours_RouteId FOREIGN KEY (RouteId) REFERENCES dbo.Routes(Id),
    CONSTRAINT FK_Tours_ActiveRouteId FOREIGN KEY (ActiveRouteId) REFERENCES dbo.Routes(Id),
    CONSTRAINT FK_Tours_CurrentRouteStopId FOREIGN KEY (CurrentRouteStopId) REFERENCES dbo.RouteStops(Id),
    CONSTRAINT FK_Tours_LastArrivedRouteStopId FOREIGN KEY (LastArrivedRouteStopId) REFERENCES dbo.RouteStops(Id),
    CONSTRAINT FK_Tours_AssignedRobotId FOREIGN KEY (AssignedRobotId) REFERENCES dbo.Robots(Id),
    CONSTRAINT FK_Tours_CreatedByUserId FOREIGN KEY (CreatedByUserId) REFERENCES dbo.Users(Id)
);
GO


-- 10. TourAllowedBranches — Các nhánh đã chuẩn bị mà Admin bật/tắt cho đúng Tour trước READY.
CREATE TABLE dbo.TourAllowedBranches
(
    Id                       UNIQUEIDENTIFIER          NOT NULL, -- Khóa chính GUID của bản ghi; ứng dụng cấp khi INSERT vì chưa có DEFAULT.
    TourId                   UNIQUEIDENTIFIER          NOT NULL, -- FK tới Tours.Id.
    RouteVariantId           UNIQUEIDENTIFIER          NOT NULL, -- FK tới RouteVariants.Id.
    IsEnabled                BIT                       NOT NULL, -- Admin cho phép dùng nhánh cho Tour này; tập cấu hình phải khóa khi READY.
    CreatedAt                DATETIMEOFFSET(3)         NOT NULL, -- Thời điểm tạo bản ghi, lưu UTC (+00:00); ứng dụng phải cấp vì chưa có DEFAULT.
    UpdatedAt                DATETIMEOFFSET(3)         NULL,     -- Thời điểm cập nhật gần nhất, UTC; NULL khi chưa cập nhật.
    RowVersion               ROWVERSION                NOT NULL, -- Token nhị phân 8 byte do SQL Server tự đổi khi ghi; dùng phát hiện cập nhật cạnh tranh, không phải thời gian.

    CONSTRAINT UQ_TourAllowedBranches_Variant UNIQUE (TourId, RouteVariantId),
    CONSTRAINT PK_TourAllowedBranches PRIMARY KEY (Id),
    CONSTRAINT FK_TourAllowedBranches_TourId FOREIGN KEY (TourId) REFERENCES dbo.Tours(Id),
    CONSTRAINT FK_TourAllowedBranches_RouteVariantId FOREIGN KEY (RouteVariantId) REFERENCES dbo.RouteVariants(Id)
);
GO


-- 11. GroupRegistrations — Một đại diện có thể tạo nhiều nhóm/đăng ký cho cùng Tour.
CREATE TABLE dbo.GroupRegistrations
(
    Id                       UNIQUEIDENTIFIER          NOT NULL, -- Khóa chính GUID của bản ghi; ứng dụng cấp khi INSERT vì chưa có DEFAULT.
    TourId                   UNIQUEIDENTIFIER          NOT NULL, -- FK tới Tours.Id.
    RepresentativeUserId     UNIQUEIDENTIFIER          NOT NULL, -- FK tới Users.Id.
    SchoolName               NVARCHAR(200)             NOT NULL, -- Tên trường đăng ký; dữ liệu của đoàn, không có bảng School riêng.
    GroupName                NVARCHAR(200)             NOT NULL, -- Tên nhóm/phòng/đoàn để phân biệt nhiều registration cùng Tour.
    ContactName              NVARCHAR(150)             NOT NULL, -- Họ tên người liên hệ của đoàn; không phải tên mọi người xem.
    ContactEmail             NVARCHAR(254)             NOT NULL, -- Email liên hệ đoàn; khác email nhận mã của từng RosterRow.
    State                    VARCHAR(20)               NOT NULL, -- SUBMITTED, APPROVED, REJECTED, CANCELLED.
    ReviewedByUserId         UNIQUEIDENTIFIER          NULL,     -- FK tới Users.Id.
    ReviewedAt               DATETIMEOFFSET(3)         NULL,     -- Thời điểm duyệt/từ chối gần nhất, UTC; NULL khi chưa xét.
    RejectionReason          NVARCHAR(1000)            NULL,     -- Lý do từ chối cho đại diện xem; NULL khi chưa có quyết định từ chối.
    SubmittedAt              DATETIMEOFFSET(3)         NOT NULL, -- Thời điểm gửi đăng ký để xét duyệt, UTC; quy ước cập nhật khi gửi lại cần thống nhất ở use case.
    CancelledAt              DATETIMEOFFSET(3)         NULL,     -- Thời điểm hủy đăng ký, UTC; NULL nếu chưa hủy.
    CreatedAt                DATETIMEOFFSET(3)         NOT NULL, -- Thời điểm tạo bản ghi, lưu UTC (+00:00); ứng dụng phải cấp vì chưa có DEFAULT.
    UpdatedAt                DATETIMEOFFSET(3)         NULL,     -- Thời điểm cập nhật gần nhất, UTC; NULL khi chưa cập nhật.
    RowVersion               ROWVERSION                NOT NULL, -- Token nhị phân 8 byte do SQL Server tự đổi khi ghi; dùng phát hiện cập nhật cạnh tranh, không phải thời gian.

    CONSTRAINT PK_GroupRegistrations PRIMARY KEY (Id),
    CONSTRAINT FK_GroupRegistrations_TourId FOREIGN KEY (TourId) REFERENCES dbo.Tours(Id),
    CONSTRAINT FK_GroupRegistrations_RepresentativeUserId FOREIGN KEY (RepresentativeUserId) REFERENCES dbo.Users(Id),
    CONSTRAINT FK_GroupRegistrations_ReviewedByUserId FOREIGN KEY (ReviewedByUserId) REFERENCES dbo.Users(Id)
);
GO


-- 12. RosterRows — Dòng đăng ký cá nhân hoặc điểm xem chung, có trạng thái tham gia riêng.
CREATE TABLE dbo.RosterRows
(
    Id                       UNIQUEIDENTIFIER          NOT NULL, -- Khóa chính GUID của bản ghi; ứng dụng cấp khi INSERT vì chưa có DEFAULT.
    RegistrationId           UNIQUEIDENTIFIER          NOT NULL, -- FK tới GroupRegistrations.Id.
    RowNumber                INT                       NOT NULL, -- Số dòng nguồn để báo lỗi/preview; không phải mã học sinh.
    RowType                  VARCHAR(30)               NOT NULL, -- INDIVIDUAL hoặc SHARED_VIEWING; import map từ CA_NHAN/DIEM_XEM_CHUNG.
    DisplayName              NVARCHAR(150)             NOT NULL, -- Họ tên cá nhân hoặc tên điểm xem chung.
    Email                    NVARCHAR(254)             NOT NULL, -- Email nhận link + Mã truy cập.
    ClassName                NVARCHAR(100)             NULL,     -- Tên lớp tùy chọn theo Excel; không dùng matching tên/lớp để cấp quyền.
    ParticipationState       VARCHAR(20)               NOT NULL CONSTRAINT DF_RosterRows_ParticipationState DEFAULT ('PENDING'), -- PENDING, ACCEPTED, REJECTED, REMOVED, EXPIRED; quyền hiệu lực theo dòng.
    ReviewedByUserId         UNIQUEIDENTIFIER          NULL,
    ReviewedAt               DATETIMEOFFSET(3)         NULL,
    ReviewReason             NVARCHAR(1000)            NULL,
    IsActive                 BIT                       NOT NULL, -- FALSE khi roster cũ bị thay; giữ tham chiếu lịch sử, không có nghĩa giữ PII vô thời hạn (ADR-0011).
    CreatedAt                DATETIMEOFFSET(3)         NOT NULL, -- Thời điểm tạo bản ghi, lưu UTC (+00:00); ứng dụng phải cấp vì chưa có DEFAULT.
    UpdatedAt                DATETIMEOFFSET(3)         NULL,     -- Thời điểm cập nhật gần nhất, UTC; NULL khi chưa cập nhật.
    RowVersion               ROWVERSION                NOT NULL, -- Token nhị phân 8 byte do SQL Server tự đổi khi ghi; dùng phát hiện cập nhật cạnh tranh, không phải thời gian.

    CONSTRAINT PK_RosterRows PRIMARY KEY (Id),
    CONSTRAINT FK_RosterRows_RegistrationId FOREIGN KEY (RegistrationId) REFERENCES dbo.GroupRegistrations(Id),
    CONSTRAINT FK_RosterRows_ReviewedByUserId FOREIGN KEY (ReviewedByUserId) REFERENCES dbo.Users(Id),
    CONSTRAINT CK_RosterRows_ParticipationState CHECK (ParticipationState IN ('PENDING','ACCEPTED','REJECTED','REMOVED','EXPIRED'))
);
GO

-- 12a. RosterEmailChangeRequests — request/review lịch sử đổi email của một dòng đã được chấp nhận.
CREATE TABLE dbo.RosterEmailChangeRequests
(
    Id                       UNIQUEIDENTIFIER          NOT NULL,
    RosterRowId              UNIQUEIDENTIFIER          NOT NULL,
    RequestId                UNIQUEIDENTIFIER          NOT NULL,
    CurrentEmail             NVARCHAR(254)             NOT NULL,
    ProposedEmail            NVARCHAR(254)             NOT NULL,
    RequestedByUserId        UNIQUEIDENTIFIER          NOT NULL,
    State                    VARCHAR(20)               NOT NULL, -- PENDING, ACCEPTED, REJECTED, EXPIRED.
    CreatedAt                DATETIMEOFFSET(3)         NOT NULL,
    ReviewedAt               DATETIMEOFFSET(3)         NULL,
    ReviewedByUserId         UNIQUEIDENTIFIER          NULL,
    ReviewReason             NVARCHAR(1000)            NULL,
    RowVersion               ROWVERSION                NOT NULL,
    CONSTRAINT PK_RosterEmailChangeRequests PRIMARY KEY (Id),
    CONSTRAINT FK_RosterEmailChangeRequests_RosterRow FOREIGN KEY (RosterRowId) REFERENCES dbo.RosterRows(Id),
    CONSTRAINT FK_RosterEmailChangeRequests_Requester FOREIGN KEY (RequestedByUserId) REFERENCES dbo.Users(Id),
    CONSTRAINT FK_RosterEmailChangeRequests_Reviewer FOREIGN KEY (ReviewedByUserId) REFERENCES dbo.Users(Id),
    CONSTRAINT CK_RosterEmailChangeRequests_State CHECK (State IN ('PENDING','ACCEPTED','REJECTED','EXPIRED')),
    CONSTRAINT CK_RosterEmailChangeRequests_DifferentEmail CHECK (CurrentEmail <> ProposedEmail),
    CONSTRAINT UQ_RosterEmailChangeRequests_Request UNIQUE (RequestedByUserId, RequestId)
);
GO


-- 13. Invitations — Một lời mời hiện hành cho một dòng roster đã duyệt.
-- Mã truy cập phải vừa kiểm tra được vừa gửi lại được: hash để validate, bản mã hóa để resend cùng mã hiện hành.
-- Khóa mã hóa/bảo vệ đặt ngoài database.
CREATE TABLE dbo.Invitations
(
    Id                       UNIQUEIDENTIFIER          NOT NULL, -- Khóa chính GUID của bản ghi; ứng dụng cấp khi INSERT vì chưa có DEFAULT.
    RosterRowId              UNIQUEIDENTIFIER          NOT NULL, -- FK tới RosterRows.Id.
    AccessCodeHash           BINARY(32)                NOT NULL, -- HMAC-SHA256 (32 byte) của mã đã chuẩn hóa; khóa ngoài DB, UNIQUE toàn cục; không log mã gốc.
    AccessCodeProtected      VARBINARY(MAX)            NOT NULL, -- Mã truy cập hiện hành đã bảo vệ để gửi lại cùng mã.
    AccessVersion            INT                       NOT NULL, -- Tăng khi thu hồi/cấp mã mới; không tăng khi chỉ resend email.
    CodeIssuedAt             DATETIMEOFFSET(3)         NOT NULL, -- Thời điểm cấp mã hiện hành, UTC; đổi khi reissue, không đổi khi chỉ resend.
    ExpiresAt                DATETIMEOFFSET(3)         NOT NULL, -- Hạn lời mời/mã; cấp mới không tự kéo dài hạn.
    RevokedAt                DATETIMEOFFSET(3)         NULL,     -- Thời điểm thu hồi, UTC; NULL chỉ là chưa thu hồi, còn phải kiểm tra hạn và quyền registration/Tour.
    CreatedAt                DATETIMEOFFSET(3)         NOT NULL, -- Thời điểm tạo bản ghi, lưu UTC (+00:00); ứng dụng phải cấp vì chưa có DEFAULT.
    UpdatedAt                DATETIMEOFFSET(3)         NULL,     -- Thời điểm cập nhật gần nhất, UTC; NULL khi chưa cập nhật.
    RowVersion               ROWVERSION                NOT NULL, -- Token nhị phân 8 byte do SQL Server tự đổi khi ghi; dùng phát hiện cập nhật cạnh tranh, không phải thời gian.

    CONSTRAINT UQ_Invitations_RosterRow UNIQUE (RosterRowId),
    CONSTRAINT UQ_Invitations_CodeHash UNIQUE (AccessCodeHash),
    CONSTRAINT PK_Invitations PRIMARY KEY (Id),
    CONSTRAINT FK_Invitations_RosterRowId FOREIGN KEY (RosterRowId) REFERENCES dbo.RosterRows(Id)
);
GO


-- 14. BrowserSessions — Session Student/shared-viewing tạo sau khi nhập Mã truy cập hợp lệ.
-- UNIQUE lọc giữ tối đa một session chưa đóng/invitation; đóng phiên quá hạn trong transaction trước cấp mới.
CREATE TABLE dbo.BrowserSessions
(
    Id                       UNIQUEIDENTIFIER          NOT NULL, -- Khóa chính GUID của bản ghi; ứng dụng cấp khi INSERT vì chưa có DEFAULT.
    InvitationId             UNIQUEIDENTIFIER          NOT NULL, -- FK tới Invitations.Id.
    SessionTokenHash         BINARY(32)                NOT NULL, -- Chỉ lưu hash của session token/cookie secret.
    DeviceTokenHash          BINARY(32)                NULL,     -- Browser binding riêng để reconnect trong grace; không dùng IP.
    CreatedAt                DATETIMEOFFSET(3)         NOT NULL, -- Thời điểm tạo bản ghi, lưu UTC (+00:00); ứng dụng phải cấp vì chưa có DEFAULT.
    LastSeenAt               DATETIMEOFFSET(3)         NULL,     -- Dùng cho giữ kết nối/reconnect hữu hạn; không phải attendance.
    ExpiresAt                DATETIMEOFFSET(3)         NOT NULL, -- Hạn session browser, UTC; backend vẫn phải kiểm tra hạn/quyền của invitation.
    EndedAt                  DATETIMEOFFSET(3)         NULL,     -- Thời điểm đóng session, UTC; NULL là chưa đóng trong DB, vẫn có thể đã hết ExpiresAt.
    EndReason                VARCHAR(30)               NULL,     -- LOGOUT, EXPIRED, REVOKED, REISSUED, IDLE_TIMEOUT (hết khoảng giữ kết nối; không phải không bấm nút).

    CONSTRAINT UQ_BrowserSessions_Token UNIQUE (SessionTokenHash),
    CONSTRAINT PK_BrowserSessions PRIMARY KEY (Id),
    CONSTRAINT FK_BrowserSessions_InvitationId FOREIGN KEY (InvitationId) REFERENCES dbo.Invitations(Id)
);
GO


-- 15. BranchRequests — Yêu cầu đổi nhánh của Representative hoặc lựa chọn trực tiếp của Staff.
-- Với REPRESENTATIVE, RegistrationId phải thuộc đúng Tour và user sở hữu registration đó; backend kiểm tra.
-- Với STAFF_DIRECT, RegistrationId có thể NULL và bản ghi có thể được tạo ACCEPTED ngay trong transaction quyết định.
-- Đóng lượt/NEEDS_ASSISTANCE phải hết hạn request cũ nguyên tử; recovery không hồi sinh request đã đóng.
CREATE TABLE dbo.BranchRequests
(
    Id                       UNIQUEIDENTIFIER          NOT NULL, -- Khóa chính GUID của bản ghi; ứng dụng cấp khi INSERT vì chưa có DEFAULT.
    TourId                   UNIQUEIDENTIFIER          NOT NULL, -- FK tới Tours.Id.
    BranchPointRouteStopId   UNIQUEIDENTIFIER          NOT NULL, -- FK tới RouteStops.Id; backend lấy từ variant, phải khớp điểm phân nhánh và Tour; không tin ID client.
    TourAllowedBranchId      UNIQUEIDENTIFIER          NOT NULL, -- FK tới TourAllowedBranches.Id; nhánh phải thuộc TourId của yêu cầu, FK đơn hiện chưa bảo đảm.
    RegistrationId           UNIQUEIDENTIFIER          NULL,     -- FK tới GroupRegistrations.Id; đoàn gửi yêu cầu phải cùng Tour; STAFF_DIRECT có thể NULL.
    RequestedByUserId        UNIQUEIDENTIFIER          NOT NULL, -- FK tới Users.Id; người gửi, phải là chủ đoàn với REPRESENTATIVE hoặc Staff có quyền với STAFF_DIRECT.
    RequestSource            VARCHAR(20)               NOT NULL, -- REPRESENTATIVE hoặc STAFF_DIRECT.
    State                    VARCHAR(20)               NOT NULL, -- PENDING, ACCEPTED, REJECTED, EXPIRED.
    RequestedAt              DATETIMEOFFSET(3)         NOT NULL, -- Thời điểm gửi yêu cầu, UTC; không thay thế định danh lượt phân nhánh.
    ResolvedByUserId         UNIQUEIDENTIFIER          NULL,     -- FK tới Users.Id; người quyết định, có thể NULL nếu chưa xử lý hoặc system cho hết hạn.
    ResolvedAt               DATETIMEOFFSET(3)         NULL,     -- Thời điểm chốt ACCEPTED/REJECTED/EXPIRED, UTC; NULL khi PENDING.
    DecisionReason           NVARCHAR(1000)            NULL,     -- Lý do quyết định cho người dùng đọc; NULL nếu chưa có.
    ExpiredReason            VARCHAR(100)              NULL,     -- Mã nguyên nhân hết hạn, ví dụ lượt đã đóng/quyền bị thu hồi; NULL nếu không áp dụng.
    RowVersion               ROWVERSION                NOT NULL, -- Token nhị phân 8 byte do SQL Server tự đổi khi ghi; dùng phát hiện cập nhật cạnh tranh, không phải thời gian.

    CONSTRAINT PK_BranchRequests PRIMARY KEY (Id),
    CONSTRAINT FK_BranchRequests_BranchPointRouteStopId FOREIGN KEY (BranchPointRouteStopId) REFERENCES dbo.RouteStops(Id),
    CONSTRAINT FK_BranchRequests_TourId FOREIGN KEY (TourId) REFERENCES dbo.Tours(Id),
    CONSTRAINT FK_BranchRequests_TourAllowedBranchId FOREIGN KEY (TourAllowedBranchId) REFERENCES dbo.TourAllowedBranches(Id),
    CONSTRAINT FK_BranchRequests_RegistrationId FOREIGN KEY (RegistrationId) REFERENCES dbo.GroupRegistrations(Id),
    CONSTRAINT FK_BranchRequests_RequestedByUserId FOREIGN KEY (RequestedByUserId) REFERENCES dbo.Users(Id),
    CONSTRAINT FK_BranchRequests_ResolvedByUserId FOREIGN KEY (ResolvedByUserId) REFERENCES dbo.Users(Id)
);
GO


-- 16. TourEvents — Nhật ký vận hành; app và role DB chỉ append (backend/database/smart-campus-tour-permissions.sql).
CREATE TABLE dbo.TourEvents
(
    Id                       BIGINT IDENTITY(1,1)      NOT NULL, -- Khóa chính BIGINT tăng tự động do SQL Server cấp; không phải số thứ tự liên tục được bảo đảm.
    TourId                   UNIQUEIDENTIFIER          NOT NULL, -- FK tới Tours.Id.
    EventType                NVARCHAR(80)              NOT NULL, -- Loại sự kiện; cần phân biệt quyết định gửi, đã gửi và phản hồi, không suy thành công từ việc đã gửi.
    OccurredAt               DATETIMEOFFSET(3)         NOT NULL, -- Thời điểm sự kiện được ghi nhận theo quy ước hệ thống, UTC; không dùng Id thay cho thời gian.
    RobotId                  UNIQUEIDENTIFIER          NULL,     -- FK tới Robots.Id.
    RouteId                  UNIQUEIDENTIFIER          NULL,     -- Route đang hiệu lực tại thời điểm event nếu liên quan.
    LegId                    UNIQUEIDENTIFIER          NULL,     -- GUID tương quan lần thực thi chặng liên quan; không phải FK, NULL nếu event không thuộc chặng.
    LegKind                  VARCHAR(30)               NULL,     -- Loại chặng TO_POI hoặc TO_END; NULL nếu event không thuộc chặng.
    StopVisitId              UNIQUEIDENTIFIER          NULL,     -- GUID lượt POI liên quan; không phải FK, dùng phân biệt callback của lượt cũ/chạy lại.
    CommandId                UNIQUEIDENTIFIER          NULL,     -- GUID tương quan các mốc của cùng lệnh; nhiều event có thể chung ID, không đặt UNIQUE đơn cột.
    TargetPoiId              UNIQUEIDENTIFIER          NULL,     -- FK tới Pois.Id.
    TargetStopOrder          INT                       NULL,     -- Thứ tự điểm đích trên RouteId tại thời điểm event; NULL nếu không nhắm một stop.
    TargetMapKey             NVARCHAR(100)             NULL,     -- Snapshot khóa bản đồ của đích tại thời điểm event; NULL nếu không áp dụng.
    TargetMapFrame           NVARCHAR(100)             NULL,     -- Snapshot frame tọa độ đích; dùng cùng TargetMapKey, NULL nếu không áp dụng.
    TargetX                  DECIMAL(10,4)             NULL,     -- Snapshot tọa độ X đích, mét; NULL nếu event không mang đích navigation.
    TargetY                  DECIMAL(10,4)             NULL,     -- Snapshot tọa độ Y đích, mét; NULL nếu event không mang đích navigation.
    TargetYaw                DECIMAL(9,6)              NULL,     -- Snapshot góc hướng thân ở đích, radian; NULL nếu không áp dụng.
    ActorUserId              UNIQUEIDENTIFIER          NULL,     -- NULL khi event tự động/system.
    ReasonCode               NVARCHAR(100)             NULL,     -- Mã nguyên nhân để lọc/đối chiếu; NULL nếu không có.
    ReasonNote               NVARCHAR(2000)            NULL,     -- Giải thích bổ sung đã loại dữ liệu nhạy cảm; NULL nếu không có.
    DataJson                 NVARCHAR(MAX)             NULL,     -- Snapshot narration: AudioUrl/NarrationText/NarrationSeconds đã dùng; hoặc dữ liệu event khác, không roster/email/mã/token.

    CONSTRAINT PK_TourEvents PRIMARY KEY (Id),
    CONSTRAINT FK_TourEvents_TourId FOREIGN KEY (TourId) REFERENCES dbo.Tours(Id),
    CONSTRAINT FK_TourEvents_RobotId FOREIGN KEY (RobotId) REFERENCES dbo.Robots(Id),
    CONSTRAINT FK_TourEvents_RouteId FOREIGN KEY (RouteId) REFERENCES dbo.Routes(Id),
    CONSTRAINT FK_TourEvents_TargetPoiId FOREIGN KEY (TargetPoiId) REFERENCES dbo.Pois(Id),
    CONSTRAINT FK_TourEvents_ActorUserId FOREIGN KEY (ActorUserId) REFERENCES dbo.Users(Id)
);
GO


-- 17. AuditLogs — Audit nghiệp vụ/quản trị/email; không chứa PII nhạy cảm hay secret.
-- TourEvents giữ log vận hành robot chi tiết; AuditLogs giữ các thao tác business/admin và kết quả tích hợp.
-- Email: mỗi lần gửi có CorrelationId riêng; append EMAIL_SEND_REQUESTED/PENDING rồi EMAIL_SEND_RESULT.
-- Kết quả ACCEPTED/FAILED/UNKNOWN ghi dòng mới cùng CorrelationId; không UPDATE dòng PENDING.
-- Retry gửi là attempt mới; thống kê theo attempt có kết quả xác nhận, không đếm mọi dòng audit.
CREATE TABLE dbo.AuditLogs
(
    Id                       BIGINT IDENTITY(1,1)      NOT NULL, -- Khóa chính BIGINT tăng tự động do SQL Server cấp; không phải số thứ tự liên tục được bảo đảm.
    ActorUserId              UNIQUEIDENTIFIER          NULL,     -- NULL nếu thao tác do system/background process thực hiện.
    TourId                   UNIQUEIDENTIFIER          NULL,     -- FK tới Tours.Id.
    RobotId                  UNIQUEIDENTIFIER          NULL,     -- FK tới Robots.Id.
    CorrelationId            UNIQUEIDENTIFIER          NULL,     -- ID tương quan command/request; bắt buộc cho mỗi email attempt theo ADR-0012, retry gửi dùng ID mới.
    [Action]                 NVARCHAR(80)              NOT NULL, -- Tên thao tác nghiệp vụ/quản trị, ví dụ gửi email hoặc thu hồi quyền; thống nhất danh mục tại ứng dụng.
    EntityType               NVARCHAR(50)              NOT NULL, -- Loại đối tượng được audit; dùng cùng EntityId để xác định bản ghi liên quan.
    EntityId                 NVARCHAR(100)             NOT NULL, -- ID đối tượng dạng chuỗi vì có cả GUID/BIGINT; tham chiếu đa loại nên không khai báo FK trực tiếp.
    ResultCode               VARCHAR(30)               NULL,     -- Email: PENDING cho REQUESTED; ACCEPTED/FAILED/UNKNOWN cho RESULT; action khác theo contract riêng.
    DataJson                 NVARCHAR(MAX)             NULL,     -- Không lưu email, roster, password, access code, token.
    OccurredAt               DATETIMEOFFSET(3)         NOT NULL, -- Thời điểm ghi nhận thao tác/kết quả, UTC.

    CONSTRAINT PK_AuditLogs PRIMARY KEY (Id),
    CONSTRAINT FK_AuditLogs_ActorUserId FOREIGN KEY (ActorUserId) REFERENCES dbo.Users(Id),
    CONSTRAINT FK_AuditLogs_TourId FOREIGN KEY (TourId) REFERENCES dbo.Tours(Id),
    CONSTRAINT FK_AuditLogs_RobotId FOREIGN KEY (RobotId) REFERENCES dbo.Robots(Id)
);
GO


-- Robots và Tours tham chiếu lẫn nhau: thêm FK này sau khi Tours đã tồn tại.
ALTER TABLE dbo.Robots
ADD CONSTRAINT FK_Robots_CurrentTourId
    FOREIGN KEY (CurrentTourId) REFERENCES dbo.Tours(Id);
GO


-- Invariant nghiệp vụ: nhiều NULL/lịch sử được phép; chỉ khóa tập đang có hiệu lực.
CREATE UNIQUE INDEX UX_BrowserSessions_OneOpen
    ON dbo.BrowserSessions(InvitationId) WHERE EndedAt IS NULL;
GO
CREATE UNIQUE INDEX UX_RosterEmailChangeRequests_OnePending
    ON dbo.RosterEmailChangeRequests(RosterRowId) WHERE State='PENDING';
GO
CREATE INDEX IX_RosterEmailChangeRequests_Review
    ON dbo.RosterEmailChangeRequests(State, CreatedAt, Id);
GO
CREATE UNIQUE INDEX UX_BranchRequests_OneAccepted
    ON dbo.BranchRequests(TourId) WHERE State = 'ACCEPTED';
GO
CREATE UNIQUE INDEX UX_BranchRequests_OnePending
    ON dbo.BranchRequests(TourId, RequestedByUserId, BranchPointRouteStopId)
    WHERE State = 'PENDING';
GO
CREATE UNIQUE INDEX UX_Robots_CurrentTour
    ON dbo.Robots(CurrentTourId) WHERE CurrentTourId IS NOT NULL;
GO

-- Tra cứu lịch sử một lời mời và ghép các mốc trong cùng lần gửi.
CREATE INDEX IX_AuditLogs_EntityTime
    ON dbo.AuditLogs(EntityType, EntityId, OccurredAt, Id);
GO
CREATE INDEX IX_AuditLogs_Correlation
    ON dbo.AuditLogs(CorrelationId, OccurredAt, Id) WHERE CorrelationId IS NOT NULL;
GO
CREATE UNIQUE INDEX UX_AuditLogs_RobotCredentialRequest
    ON dbo.AuditLogs(RobotId, CorrelationId)
    WHERE RobotId IS NOT NULL AND CorrelationId IS NOT NULL AND
        [Action] IN (N'ROBOT_CREDENTIAL_ISSUED', N'ROBOT_CREDENTIAL_ROTATED', N'ROBOT_CREDENTIAL_REVOKED');
GO
CREATE UNIQUE INDEX UX_AuditLogs_RobotMapAssignmentRequest
    ON dbo.AuditLogs(ActorUserId, CorrelationId)
    WHERE ActorUserId IS NOT NULL AND CorrelationId IS NOT NULL AND
        [Action] IN (N'ROBOT_MAP_ASSIGNED', N'ROBOT_MAP_CLEARED');
GO

/*
Ranh giới còn cần backend triển khai theo ADR-0012:
- Chống trùng email trong Tour: mọi đường ghi roster/duyệt/sửa email lấy UPDLOCK
  trên cùng bản ghi Tour trước kiểm tra và ghi, giữ đến commit.
- Kiểm tra cùng Tour/route/điểm phân nhánh; FK đơn chưa kiểm tra quan hệ chéo.
- RowVersion cần được dùng trong UPDATE có điều kiện; chỉ quyết định thắng được phát lệnh.
- Reissue đóng session cũ nguyên tử; EndedAt NULL vẫn có thể đã hết ExpiresAt.
- Role STAFF được vận hành mọi Tour; không có OperatorUserId.
- Snapshot này chưa thay EF v1.0, không phải migration; chưa có CHECK/DEFAULT.
*/

-- ADR-0021 additions: immutable map packages, deployment checks, POI revisions and verification history.
IF OBJECT_ID(N'dbo.MapAreas', N'U') IS NULL
BEGIN
    CREATE TABLE dbo.MapAreas
    (
        AreaKey                 NVARCHAR(100)       NOT NULL,
        DisplayName             NVARCHAR(150)       NOT NULL,
        CreatedByUserId         UNIQUEIDENTIFIER    NOT NULL,
        CreatedAt               DATETIMEOFFSET(3)   NOT NULL,
        ActiveVersionIdAtRetire UNIQUEIDENTIFIER    NULL,
        CONSTRAINT PK_MapAreas PRIMARY KEY (AreaKey),
        CONSTRAINT FK_MapAreas_CreatedByUserId FOREIGN KEY (CreatedByUserId) REFERENCES dbo.Users(Id)
    );
END;

IF OBJECT_ID(N'dbo.MapVersions', N'U') IS NULL
BEGIN
    CREATE TABLE dbo.MapVersions
    (
        Id                  UNIQUEIDENTIFIER    NOT NULL,
        AreaKey             NVARCHAR(100)       NOT NULL,
        VersionNumber       INT                 NOT NULL,
        MapKey              NVARCHAR(100)       NOT NULL,
        PackageFileName     NVARCHAR(255)       NOT NULL,
        PackageSha256       BINARY(32)          NOT NULL,
        RequestHash         BINARY(32)          NOT NULL,
        PackageBytes        VARBINARY(MAX)      NOT NULL,
        ImageFileName       NVARCHAR(255)       NOT NULL,
        ImageWidth          INT                 NOT NULL,
        ImageHeight         INT                 NOT NULL,
        Resolution          DECIMAL(12,6)       NOT NULL,
        OriginX             DECIMAL(10,4)       NOT NULL,
        OriginY             DECIMAL(10,4)       NOT NULL,
        OriginYaw           DECIMAL(9,6)        NOT NULL,
        Negate              BIT                 NOT NULL,
        OccupiedThreshold   DECIMAL(5,4)        NOT NULL,
        FreeThreshold       DECIMAL(5,4)        NOT NULL,
        FrameId             NVARCHAR(100)       NOT NULL,
        ValidationStatus    VARCHAR(20)         NOT NULL,
        UploadedByUserId    UNIQUEIDENTIFIER    NOT NULL,
        UploadRequestId     UNIQUEIDENTIFIER    NOT NULL,
        UploadedAt          DATETIMEOFFSET(3)   NOT NULL,
        -- v1.29 (ADR-0092): nguồn phiên bản. UPLOAD = gói tải tay (mọi dữ liệu cũ); ROBOT_SCAN = robot quét từ web;
        -- EDITED = gói chỉnh tải lên từ một phiên bản ROBOT_SCAN/EDITED cùng khu vực.
        Source              VARCHAR(20)         NOT NULL CONSTRAINT DF_MapVersions_Source DEFAULT 'UPLOAD',
        SourceMapVersionId  UNIQUEIDENTIFIER    NULL,     -- Chỉ EDITED: phiên bản được chỉnh.
        ScannedByRobotId    UNIQUEIDENTIFIER    NULL,     -- Chỉ ROBOT_SCAN: robot đã quét.
        ScanStartedAt       DATETIMEOFFSET(3)   NULL,     -- Chỉ ROBOT_SCAN: lúc bắt đầu phiên quét, UTC.
        ScanEndedAt         DATETIMEOFFSET(3)   NULL,     -- Chỉ ROBOT_SCAN: lúc nhận gói của phiên quét, UTC.
        CONSTRAINT PK_MapVersions PRIMARY KEY (Id),
        CONSTRAINT FK_MapVersions_AreaKey FOREIGN KEY (AreaKey) REFERENCES dbo.MapAreas(AreaKey),
        CONSTRAINT FK_MapVersions_UploadedByUserId FOREIGN KEY (UploadedByUserId) REFERENCES dbo.Users(Id),
        CONSTRAINT UQ_MapVersions_AreaVersion UNIQUE (AreaKey, VersionNumber),
        CONSTRAINT UQ_MapVersions_MapKey UNIQUE (MapKey),
        CONSTRAINT UQ_MapVersions_UploaderRequest UNIQUE (UploadedByUserId, UploadRequestId),
        CONSTRAINT CK_MapVersions_VersionNumber CHECK (VersionNumber > 0),
        CONSTRAINT CK_MapVersions_PackageLength CHECK (DATALENGTH(PackageBytes) BETWEEN 1 AND 33554432),
        CONSTRAINT CK_MapVersions_Dimensions CHECK (ImageWidth BETWEEN 1 AND 8192 AND ImageHeight BETWEEN 1 AND 8192 AND CONVERT(BIGINT, ImageWidth) * ImageHeight <= 32000000),
        CONSTRAINT CK_MapVersions_Resolution CHECK (Resolution > 0),
        CONSTRAINT CK_MapVersions_OriginYaw CHECK (OriginYaw = 0),
        CONSTRAINT CK_MapVersions_Thresholds CHECK (FreeThreshold >= 0 AND OccupiedThreshold <= 1 AND FreeThreshold < OccupiedThreshold),
        CONSTRAINT CK_MapVersions_Frame CHECK (FrameId = N'map'),
        CONSTRAINT CK_MapVersions_ValidationStatus CHECK (ValidationStatus = 'VALID'),
        CONSTRAINT FK_MapVersions_SourceMapVersionId FOREIGN KEY (SourceMapVersionId) REFERENCES dbo.MapVersions(Id),
        CONSTRAINT CK_MapVersions_Source CHECK (Source IN ('UPLOAD','ROBOT_SCAN','EDITED')),
        CONSTRAINT CK_MapVersions_SourceDetail CHECK
            ((Source = 'UPLOAD' AND SourceMapVersionId IS NULL AND ScannedByRobotId IS NULL AND ScanStartedAt IS NULL AND ScanEndedAt IS NULL)
             OR (Source = 'ROBOT_SCAN' AND SourceMapVersionId IS NULL AND ScannedByRobotId IS NOT NULL
                 AND ScanStartedAt IS NOT NULL AND ScanEndedAt IS NOT NULL AND ScanEndedAt >= ScanStartedAt)
             OR (Source = 'EDITED' AND SourceMapVersionId IS NOT NULL AND SourceMapVersionId <> Id
                 AND ScannedByRobotId IS NULL AND ScanStartedAt IS NULL AND ScanEndedAt IS NULL))
    );
    CREATE INDEX IX_MapVersions_AreaUploaded ON dbo.MapVersions(AreaKey, UploadedAt DESC, Id);
END;

ALTER TABLE dbo.Robots ADD CONSTRAINT FK_Robots_AssignedMapVersionId FOREIGN KEY (AssignedMapVersionId) REFERENCES dbo.MapVersions(Id);
ALTER TABLE dbo.MapVersions ADD CONSTRAINT FK_MapVersions_ScannedByRobotId FOREIGN KEY (ScannedByRobotId) REFERENCES dbo.Robots(Id);
ALTER TABLE dbo.MapAreas ADD CONSTRAINT FK_MapAreas_ActiveVersionIdAtRetire FOREIGN KEY (ActiveVersionIdAtRetire) REFERENCES dbo.MapVersions(Id);
GO

IF OBJECT_ID(N'dbo.MapDeploymentChecks', N'U') IS NULL
BEGIN
CREATE TABLE dbo.MapDeploymentChecks
    (
        Id                  UNIQUEIDENTIFIER    NOT NULL,
        MapVersionId        UNIQUEIDENTIFIER    NOT NULL,
        RobotId             UNIQUEIDENTIFIER    NOT NULL,
        PackageSha256       BINARY(32)          NOT NULL,
        LocalizationPassed  BIT                 NOT NULL,
        DisplayPassed       BIT                 NOT NULL,
        EvidenceNote        NVARCHAR(2000)      NOT NULL,
        CheckedByUserId     UNIQUEIDENTIFIER    NOT NULL,
        RequestId           UNIQUEIDENTIFIER    NOT NULL,
        RequestHash         BINARY(32)          NOT NULL,
        CheckedAt           DATETIMEOFFSET(3)   NOT NULL,
        CONSTRAINT PK_MapDeploymentChecks PRIMARY KEY (Id),
        CONSTRAINT FK_MapDeploymentChecks_MapVersionId FOREIGN KEY (MapVersionId) REFERENCES dbo.MapVersions(Id),
        CONSTRAINT FK_MapDeploymentChecks_RobotId FOREIGN KEY (RobotId) REFERENCES dbo.Robots(Id),
        CONSTRAINT FK_MapDeploymentChecks_CheckedByUserId FOREIGN KEY (CheckedByUserId) REFERENCES dbo.Users(Id),
        CONSTRAINT UQ_MapDeploymentChecks_ActorRequest UNIQUE (CheckedByUserId, RequestId),
        CONSTRAINT CK_MapDeploymentChecks_Evidence CHECK (LEN(LTRIM(RTRIM(EvidenceNote))) > 0)
    );
    CREATE INDEX IX_MapDeploymentChecks_VersionTime ON dbo.MapDeploymentChecks(MapVersionId, CheckedAt DESC, Id);
END;

IF OBJECT_ID(N'dbo.PoiProposals', N'U') IS NULL
BEGIN
    CREATE TABLE dbo.PoiProposals
    (
        Id                  UNIQUEIDENTIFIER    NOT NULL,
        CreatedByUserId     UNIQUEIDENTIFIER    NOT NULL,
        CreateRequestId     UNIQUEIDENTIFIER    NOT NULL,
        CreateRequestHash   BINARY(32)          NOT NULL,
        CurrentRevision     INT                 NOT NULL,
        CreatedAt           DATETIMEOFFSET(3)   NOT NULL,
        UpdatedAt           DATETIMEOFFSET(3)   NULL,
        RowVersion          ROWVERSION          NOT NULL,
        SourceAreaKey       NVARCHAR(100)       NULL,
        SourcePoiId         NVARCHAR(64)        NULL,
        CONSTRAINT PK_PoiProposals PRIMARY KEY (Id),
        CONSTRAINT FK_PoiProposals_CreatedByUserId FOREIGN KEY (CreatedByUserId) REFERENCES dbo.Users(Id),
        CONSTRAINT FK_PoiProposals_SourceAreaKey FOREIGN KEY (SourceAreaKey) REFERENCES dbo.MapAreas(AreaKey),
        CONSTRAINT UQ_PoiProposals_OwnerRequest UNIQUE (CreatedByUserId, CreateRequestId),
        CONSTRAINT CK_PoiProposals_CurrentRevision CHECK (CurrentRevision > 0),
        CONSTRAINT CK_PoiProposals_Source_Complete CHECK ((SourceAreaKey IS NULL AND SourcePoiId IS NULL) OR (SourceAreaKey IS NOT NULL AND SourcePoiId IS NOT NULL))
    );
    CREATE UNIQUE INDEX UX_PoiProposals_Source ON dbo.PoiProposals(SourceAreaKey, SourcePoiId) WHERE SourcePoiId IS NOT NULL;
END;

IF OBJECT_ID(N'dbo.PoiProposalRevisions', N'U') IS NULL
BEGIN
    CREATE TABLE dbo.PoiProposalRevisions
    (
        Id                  UNIQUEIDENTIFIER    NOT NULL,
        ProposalId          UNIQUEIDENTIFIER    NOT NULL,
        RevisionNumber      INT                 NOT NULL,
        MapVersionId        UNIQUEIDENTIFIER    NOT NULL,
        Name                NVARCHAR(150)       NOT NULL,
        Purpose             NVARCHAR(500)       NOT NULL,
        Description         NVARCHAR(2000)      NULL,
        X                   DECIMAL(10,4)       NOT NULL,
        Y                   DECIMAL(10,4)       NOT NULL,
        Yaw                 DECIMAL(9,6)        NOT NULL,
        CameraPreset        NVARCHAR(80)        NOT NULL,
        NarrationText       NVARCHAR(4000)      NULL,
        FallbackVideoUrl    NVARCHAR(2048)      NULL,
        NavigationFingerprint BINARY(32)        NOT NULL,
        RequestId           UNIQUEIDENTIFIER    NOT NULL,
        RequestHash         BINARY(32)          NOT NULL,
        CreatedByUserId     UNIQUEIDENTIFIER    NOT NULL,
        CreatedAt           DATETIMEOFFSET(3)   NOT NULL,
        CONSTRAINT PK_PoiProposalRevisions PRIMARY KEY (Id),
        CONSTRAINT FK_PoiProposalRevisions_ProposalId FOREIGN KEY (ProposalId) REFERENCES dbo.PoiProposals(Id),
        CONSTRAINT FK_PoiProposalRevisions_MapVersionId FOREIGN KEY (MapVersionId) REFERENCES dbo.MapVersions(Id),
        CONSTRAINT FK_PoiProposalRevisions_CreatedByUserId FOREIGN KEY (CreatedByUserId) REFERENCES dbo.Users(Id),
        CONSTRAINT UQ_PoiProposalRevisions_Number UNIQUE (ProposalId, RevisionNumber),
        CONSTRAINT UQ_PoiProposalRevisions_Request UNIQUE (ProposalId, RequestId),
        CONSTRAINT CK_PoiProposalRevisions_Number CHECK (RevisionNumber > 0),
        CONSTRAINT CK_PoiProposalRevisions_FallbackVideoHttps CHECK (FallbackVideoUrl IS NULL OR FallbackVideoUrl LIKE N'https://%')
    );
    CREATE INDEX IX_PoiProposalRevisions_MapVersion ON dbo.PoiProposalRevisions(MapVersionId, CreatedAt, Id);
END;

IF OBJECT_ID(N'dbo.PoiProposalSubmissions', N'U') IS NULL
BEGIN
    CREATE TABLE dbo.PoiProposalSubmissions
    (
        Id                  UNIQUEIDENTIFIER    NOT NULL,
        ProposalRevisionId  UNIQUEIDENTIFIER    NOT NULL,
        SubmittedByUserId   UNIQUEIDENTIFIER    NOT NULL,
        RequestId           UNIQUEIDENTIFIER    NOT NULL,
        RequestHash         BINARY(32)          NOT NULL,
        SubmittedAt         DATETIMEOFFSET(3)   NOT NULL,
        CONSTRAINT PK_PoiProposalSubmissions PRIMARY KEY (Id),
        CONSTRAINT FK_PoiProposalSubmissions_RevisionId FOREIGN KEY (ProposalRevisionId) REFERENCES dbo.PoiProposalRevisions(Id),
        CONSTRAINT FK_PoiProposalSubmissions_SubmittedByUserId FOREIGN KEY (SubmittedByUserId) REFERENCES dbo.Users(Id),
        CONSTRAINT UQ_PoiProposalSubmissions_Revision UNIQUE (ProposalRevisionId),
        CONSTRAINT UQ_PoiProposalSubmissions_ActorRequest UNIQUE (SubmittedByUserId, RequestId)
    );
    CREATE INDEX IX_PoiProposalSubmissions_SubmittedAt ON dbo.PoiProposalSubmissions(SubmittedAt, ProposalRevisionId);
END;

IF OBJECT_ID(N'dbo.PoiVerificationRecords', N'U') IS NULL
BEGIN
    CREATE TABLE dbo.PoiVerificationRecords
    (
        Id                      UNIQUEIDENTIFIER    NOT NULL,
        ProposalRevisionId      UNIQUEIDENTIFIER    NOT NULL,
        MapVersionId            UNIQUEIDENTIFIER    NOT NULL,
        RobotId                 UNIQUEIDENTIFIER    NOT NULL,
        NavigationFingerprint   BINARY(32)          NOT NULL,
        ResultCode              VARCHAR(10)         NOT NULL,
        Reached                 BIT                 NULL,
        Stopped                 BIT                 NULL,
        LocalizationPassed      BIT                 NULL,
        CameraPresetConfirmed   BIT                 NULL,
        Reason                  NVARCHAR(1000)      NULL,
        EvidenceNote            NVARCHAR(2000)      NOT NULL,
        CheckedByUserId         UNIQUEIDENTIFIER    NOT NULL,
        RequestId               UNIQUEIDENTIFIER    NOT NULL,
        RequestHash             BINARY(32)          NOT NULL,
        CheckedAt               DATETIMEOFFSET(3)   NOT NULL,
        VerificationMethod      VARCHAR(20)         NOT NULL CONSTRAINT DF_PoiVerificationRecords_Method DEFAULT ('MANUAL_CHECK'),
        SourceFileSha256        BINARY(32)          NULL,
        SourceFileContent       VARBINARY(MAX)      NULL,
        CONSTRAINT PK_PoiVerificationRecords PRIMARY KEY (Id),
        CONSTRAINT FK_PoiVerificationRecords_RevisionId FOREIGN KEY (ProposalRevisionId) REFERENCES dbo.PoiProposalRevisions(Id),
        CONSTRAINT FK_PoiVerificationRecords_MapVersionId FOREIGN KEY (MapVersionId) REFERENCES dbo.MapVersions(Id),
        CONSTRAINT FK_PoiVerificationRecords_RobotId FOREIGN KEY (RobotId) REFERENCES dbo.Robots(Id),
        CONSTRAINT FK_PoiVerificationRecords_CheckedByUserId FOREIGN KEY (CheckedByUserId) REFERENCES dbo.Users(Id),
        CONSTRAINT UQ_PoiVerificationRecords_Revision UNIQUE (ProposalRevisionId),
        CONSTRAINT UQ_PoiVerificationRecords_ActorRequest UNIQUE (CheckedByUserId, RequestId),
        CONSTRAINT CK_PoiVerificationRecords_Result CHECK (ResultCode IN ('PASS','FAIL')),
        CONSTRAINT CK_PoiVerificationRecords_Evidence CHECK (LEN(LTRIM(RTRIM(EvidenceNote))) > 0),
        CONSTRAINT CK_PoiVerificationRecords_Pass CHECK (VerificationMethod <> 'MANUAL_CHECK' OR ResultCode <> 'PASS' OR (Reached = 1 AND Stopped = 1 AND LocalizationPassed = 1 AND CameraPresetConfirmed = 1)),
        CONSTRAINT CK_PoiVerificationRecords_Fail CHECK (VerificationMethod <> 'MANUAL_CHECK' OR ResultCode <> 'FAIL' OR (Reason IS NOT NULL AND LEN(LTRIM(RTRIM(Reason))) > 0 AND (Reached = 0 OR Stopped = 0 OR LocalizationPassed = 0 OR CameraPresetConfirmed = 0))),
        CONSTRAINT CK_PoiVerificationRecords_MethodEvidence CHECK (
            (VerificationMethod = 'MANUAL_CHECK' AND Reached IS NOT NULL AND Stopped IS NOT NULL AND LocalizationPassed IS NOT NULL AND CameraPresetConfirmed IS NOT NULL
                AND SourceFileSha256 IS NULL AND SourceFileContent IS NULL)
            OR (VerificationMethod = 'POSE_CAPTURE' AND ResultCode = 'PASS' AND Reached IS NULL AND Stopped IS NULL AND LocalizationPassed IS NULL AND CameraPresetConfirmed IS NULL
                AND SourceFileSha256 IS NOT NULL AND SourceFileContent IS NOT NULL AND DATALENGTH(SourceFileContent) BETWEEN 1 AND 65536)
            OR (VerificationMethod = 'ROBOT_RUN' AND ResultCode = 'PASS' AND Reached IS NULL AND Stopped IS NULL AND LocalizationPassed IS NULL AND CameraPresetConfirmed IS NULL
                AND SourceFileSha256 IS NULL AND SourceFileContent IS NULL))
    );
    CREATE INDEX IX_PoiVerificationRecords_FingerprintTime ON dbo.PoiVerificationRecords(MapVersionId, NavigationFingerprint, CheckedAt DESC, Id);
END;

-- v1.3: immutable Route revisions and append-only manual route-test evidence (ADR-0023).
IF COL_LENGTH(N'dbo.Routes', N'AuthoringMode') IS NULL
BEGIN
    ALTER TABLE dbo.Routes ADD AuthoringMode VARCHAR(20) NOT NULL
        CONSTRAINT DF_Routes_AuthoringMode DEFAULT ('LEGACY') WITH VALUES;
END;
GO
IF NOT EXISTS (SELECT 1 FROM sys.check_constraints WHERE name=N'CK_Routes_AuthoringMode')
    ALTER TABLE dbo.Routes ADD CONSTRAINT CK_Routes_AuthoringMode CHECK (AuthoringMode IN ('LEGACY','VERSIONED'));
GO

IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE object_id=OBJECT_ID(N'dbo.PoiProposalRevisions') AND name=N'UQ_PoiProposalRevisions_ExactMapFingerprint')
    CREATE UNIQUE INDEX UQ_PoiProposalRevisions_ExactMapFingerprint ON dbo.PoiProposalRevisions(Id, MapVersionId, NavigationFingerprint);
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE object_id=OBJECT_ID(N'dbo.PoiVerificationRecords') AND name=N'UQ_PoiVerificationRecords_ExactEvidence')
    CREATE UNIQUE INDEX UQ_PoiVerificationRecords_ExactEvidence ON dbo.PoiVerificationRecords(Id, MapVersionId, NavigationFingerprint);
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE object_id=OBJECT_ID(N'dbo.MapDeploymentChecks') AND name=N'UQ_MapDeploymentChecks_ExactMap')
    CREATE UNIQUE INDEX UQ_MapDeploymentChecks_ExactMap ON dbo.MapDeploymentChecks(Id, MapVersionId);
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE object_id=OBJECT_ID(N'dbo.MapDeploymentChecks') AND name=N'UQ_MapDeploymentChecks_ExactMapChecksum')
    CREATE UNIQUE INDEX UQ_MapDeploymentChecks_ExactMapChecksum ON dbo.MapDeploymentChecks(Id, MapVersionId, PackageSha256);
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE object_id=OBJECT_ID(N'dbo.MapVersions') AND name=N'UQ_MapVersions_ExactPackage')
    CREATE UNIQUE INDEX UQ_MapVersions_ExactPackage ON dbo.MapVersions(Id, PackageSha256);
-- v1.13: one version per package within a map area (ADR-0040).
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE object_id=OBJECT_ID(N'dbo.MapVersions') AND name=N'UX_MapVersions_Area_PackageSha256')
    CREATE UNIQUE INDEX UX_MapVersions_Area_PackageSha256 ON dbo.MapVersions(AreaKey, PackageSha256);

IF OBJECT_ID(N'dbo.RouteRevisions', N'U') IS NULL
BEGIN
    CREATE TABLE dbo.RouteRevisions
    (
        Id UNIQUEIDENTIFIER NOT NULL,
        RouteId UNIQUEIDENTIFIER NOT NULL,
        RevisionNumber INT NOT NULL,
        Name NVARCHAR(150) NOT NULL,
        Description NVARCHAR(1000) NULL,
        MapVersionId UNIQUEIDENTIFIER NOT NULL,
        MapPackageSha256 BINARY(32) NOT NULL,
        StartX DECIMAL(10,4) NOT NULL, StartY DECIMAL(10,4) NOT NULL, StartYaw DECIMAL(9,6) NOT NULL,
        EndMode VARCHAR(20) NOT NULL, EndX DECIMAL(10,4) NULL, EndY DECIMAL(10,4) NULL, EndYaw DECIMAL(9,6) NULL,
        NavigationFingerprint BINARY(32) NOT NULL,
        RequestId UNIQUEIDENTIFIER NOT NULL, RequestHash BINARY(32) NOT NULL,
        CreatedByUserId UNIQUEIDENTIFIER NOT NULL, CreatedAt DATETIMEOFFSET(3) NOT NULL,
        CONSTRAINT PK_RouteRevisions PRIMARY KEY (Id),
        CONSTRAINT FK_RouteRevisions_Route FOREIGN KEY (RouteId) REFERENCES dbo.Routes(Id),
        CONSTRAINT FK_RouteRevisions_Map FOREIGN KEY (MapVersionId) REFERENCES dbo.MapVersions(Id),
        CONSTRAINT FK_RouteRevisions_MapChecksum FOREIGN KEY (MapVersionId, MapPackageSha256) REFERENCES dbo.MapVersions(Id, PackageSha256),
        CONSTRAINT FK_RouteRevisions_CreatedBy FOREIGN KEY (CreatedByUserId) REFERENCES dbo.Users(Id),
        CONSTRAINT UQ_RouteRevisions_Number UNIQUE (RouteId, RevisionNumber),
        CONSTRAINT UQ_RouteRevisions_Request UNIQUE (CreatedByUserId, RequestId),
        CONSTRAINT UQ_RouteRevisions_IdMap UNIQUE (Id, MapVersionId),
        CONSTRAINT UQ_RouteRevisions_MapFingerprint UNIQUE (Id, MapVersionId, NavigationFingerprint),
        CONSTRAINT UQ_RouteRevisions_MapChecksumFingerprint UNIQUE (Id, MapVersionId, MapPackageSha256, NavigationFingerprint),
        CONSTRAINT CK_RouteRevisions_Number CHECK (RevisionNumber > 0),
        CONSTRAINT CK_RouteRevisions_EndMode CHECK ((EndMode='POSE' AND EndX IS NOT NULL AND EndY IS NOT NULL AND EndYaw IS NOT NULL) OR (EndMode='LAST_POI' AND EndX IS NULL AND EndY IS NULL AND EndYaw IS NULL))
    );
    CREATE INDEX IX_RouteRevisions_Map ON dbo.RouteRevisions(MapVersionId, CreatedAt, Id);
END;

IF OBJECT_ID(N'dbo.RouteRevisionSubmissions', N'U') IS NULL
BEGIN
    CREATE TABLE dbo.RouteRevisionSubmissions
    (
        Id UNIQUEIDENTIFIER NOT NULL,
        RouteRevisionId UNIQUEIDENTIFIER NOT NULL,
        RequestId UNIQUEIDENTIFIER NOT NULL,
        RequestHash BINARY(32) NOT NULL,
        SubmittedByUserId UNIQUEIDENTIFIER NOT NULL,
        SubmittedAt DATETIMEOFFSET(3) NOT NULL,
        CONSTRAINT PK_RouteRevisionSubmissions PRIMARY KEY (Id),
        CONSTRAINT FK_RouteRevisionSubmissions_Revision FOREIGN KEY (RouteRevisionId) REFERENCES dbo.RouteRevisions(Id),
        CONSTRAINT FK_RouteRevisionSubmissions_User FOREIGN KEY (SubmittedByUserId) REFERENCES dbo.Users(Id),
        CONSTRAINT UQ_RouteRevisionSubmissions_Revision UNIQUE (RouteRevisionId),
        CONSTRAINT UQ_RouteRevisionSubmissions_Request UNIQUE (SubmittedByUserId, RequestId)
    );
END;

IF OBJECT_ID(N'dbo.RouteRevisionStops', N'U') IS NULL
BEGIN
    CREATE TABLE dbo.RouteRevisionStops
    (
        Id UNIQUEIDENTIFIER NOT NULL,
        RouteRevisionId UNIQUEIDENTIFIER NOT NULL,
        PoiProposalRevisionId UNIQUEIDENTIFIER NOT NULL,
        SourcePoiVerificationRecordId UNIQUEIDENTIFIER NOT NULL,
        MapVersionId UNIQUEIDENTIFIER NOT NULL,
        PoiNavigationFingerprint BINARY(32) NOT NULL,
        StopOrder INT NOT NULL,
        DwellSeconds INT NOT NULL,
        HeadStepsJson NVARCHAR(4000) NOT NULL,
        Name NVARCHAR(150) NOT NULL,
        X DECIMAL(10,4) NOT NULL, Y DECIMAL(10,4) NOT NULL, Yaw DECIMAL(9,6) NOT NULL,
        CameraPreset NVARCHAR(80) NOT NULL,
        NarrationText NVARCHAR(4000) NULL,
        FallbackVideoUrl NVARCHAR(2048) NULL,
        CONSTRAINT PK_RouteRevisionStops PRIMARY KEY (Id),
        CONSTRAINT FK_RouteRevisionStops_RevisionMap FOREIGN KEY (RouteRevisionId, MapVersionId) REFERENCES dbo.RouteRevisions(Id, MapVersionId),
        CONSTRAINT FK_RouteRevisionStops_PoiMapFingerprint FOREIGN KEY (PoiProposalRevisionId, MapVersionId, PoiNavigationFingerprint) REFERENCES dbo.PoiProposalRevisions(Id, MapVersionId, NavigationFingerprint),
        CONSTRAINT FK_RouteRevisionStops_SourceEvidence FOREIGN KEY (SourcePoiVerificationRecordId, MapVersionId, PoiNavigationFingerprint) REFERENCES dbo.PoiVerificationRecords(Id, MapVersionId, NavigationFingerprint),
        CONSTRAINT UQ_RouteRevisionStops_Order UNIQUE (RouteRevisionId, StopOrder),
        CONSTRAINT UQ_RouteRevisionStops_Poi UNIQUE (RouteRevisionId, PoiProposalRevisionId),
        CONSTRAINT CK_RouteRevisionStops_Order CHECK (StopOrder > 0),
        CONSTRAINT CK_RouteRevisionStops_Dwell CHECK (DwellSeconds BETWEEN 1 AND 3600),
        CONSTRAINT CK_RouteRevisionStops_FallbackVideoHttps CHECK (FallbackVideoUrl IS NULL OR FallbackVideoUrl LIKE N'https://%')
    );
END;

IF OBJECT_ID(N'dbo.RouteTestRuns', N'U') IS NULL
BEGIN
    CREATE TABLE dbo.RouteTestRuns
    (
        Id UNIQUEIDENTIFIER NOT NULL,
        RouteRevisionId UNIQUEIDENTIFIER NOT NULL,
        NavigationFingerprint BINARY(32) NOT NULL,
        MapVersionId UNIQUEIDENTIFIER NOT NULL,
        MapDeploymentCheckId UNIQUEIDENTIFIER NOT NULL,
        MapPackageSha256 BINARY(32) NOT NULL,
        RobotId UNIQUEIDENTIFIER NOT NULL,
        CheckedByUserId UNIQUEIDENTIFIER NOT NULL,
        ParticipatingStaffUserId UNIQUEIDENTIFIER NOT NULL,
        ResultCode VARCHAR(10) NOT NULL,
        AllStopsReached BIT NOT NULL, SafelyStopped BIT NOT NULL, LocalizationPassed BIT NOT NULL,
        MeasuredDurationSeconds INT NOT NULL,
        FailureReason NVARCHAR(1000) NULL,
        EvidenceNote NVARCHAR(2000) NOT NULL,
        RequestId UNIQUEIDENTIFIER NOT NULL, RequestHash BINARY(32) NOT NULL,
        CheckedAt DATETIMEOFFSET(3) NOT NULL,
        MeasurementBasis NVARCHAR(32) NULL,
        CONSTRAINT PK_RouteTestRuns PRIMARY KEY (Id),
        CONSTRAINT FK_RouteTestRuns_ExactRevision FOREIGN KEY (RouteRevisionId, MapVersionId, NavigationFingerprint) REFERENCES dbo.RouteRevisions(Id, MapVersionId, NavigationFingerprint),
        CONSTRAINT FK_RouteTestRuns_Deployment FOREIGN KEY (MapDeploymentCheckId, MapVersionId, MapPackageSha256) REFERENCES dbo.MapDeploymentChecks(Id, MapVersionId, PackageSha256),
        CONSTRAINT FK_RouteTestRuns_Robot FOREIGN KEY (RobotId) REFERENCES dbo.Robots(Id),
        CONSTRAINT FK_RouteTestRuns_Checker FOREIGN KEY (CheckedByUserId) REFERENCES dbo.Users(Id),
        CONSTRAINT FK_RouteTestRuns_Staff FOREIGN KEY (ParticipatingStaffUserId) REFERENCES dbo.Users(Id),
        CONSTRAINT UQ_RouteTestRuns_Request UNIQUE (CheckedByUserId, RequestId),
        CONSTRAINT CK_RouteTestRuns_Result CHECK (ResultCode IN ('PASS','FAIL')),
        CONSTRAINT CK_RouteTestRuns_Duration CHECK (MeasuredDurationSeconds BETWEEN 1 AND 86400),
        CONSTRAINT CK_RouteTestRuns_MeasurementBasis CHECK (MeasurementBasis IS NULL OR MeasurementBasis = N'TOTAL_WITH_DWELL'),
        CONSTRAINT CK_RouteTestRuns_Evidence CHECK (LEN(LTRIM(RTRIM(EvidenceNote))) > 0),
        CONSTRAINT CK_RouteTestRuns_Pass CHECK (ResultCode <> 'PASS' OR (AllStopsReached=1 AND SafelyStopped=1 AND LocalizationPassed=1)),
        CONSTRAINT CK_RouteTestRuns_Fail CHECK (ResultCode <> 'FAIL' OR (FailureReason IS NOT NULL AND LEN(LTRIM(RTRIM(FailureReason)))>0 AND (AllStopsReached=0 OR SafelyStopped=0 OR LocalizationPassed=0)))
    );
    CREATE INDEX IX_RouteTestRuns_Effective ON dbo.RouteTestRuns(RouteRevisionId, NavigationFingerprint, CheckedAt DESC, Id);
END;
GO

-- v1.9: a Tour scheduled from one exact tested RouteRevision (ADR-0034).
ALTER TABLE dbo.Tours ADD
    RouteRevisionId UNIQUEIDENTIFIER NULL, -- Phiên bản tuyến đã kiểm chứng; NULL ở Tour kiểu cũ.
    OperatorUserId UNIQUEIDENTIFIER NULL; -- Staff vận hành được gán; NULL ở Tour kiểu cũ.
GO
ALTER TABLE dbo.Tours WITH CHECK ADD
    CONSTRAINT CK_Tours_VersionedTarget_Complete CHECK
        ((RouteRevisionId IS NULL AND OperatorUserId IS NULL) OR (RouteRevisionId IS NOT NULL AND OperatorUserId IS NOT NULL)),
    CONSTRAINT FK_Tours_RouteRevisionId FOREIGN KEY (RouteRevisionId) REFERENCES dbo.RouteRevisions(Id),
    CONSTRAINT FK_Tours_OperatorUserId FOREIGN KEY (OperatorUserId) REFERENCES dbo.Users(Id);
GO
CREATE INDEX IX_Tours_RouteRevisionId ON dbo.Tours(RouteRevisionId) WHERE RouteRevisionId IS NOT NULL;
GO
CREATE TABLE dbo.TourRobotReservations
(
    Id UNIQUEIDENTIFIER NOT NULL,
    TourId UNIQUEIDENTIFIER NOT NULL,
    RobotId UNIQUEIDENTIFIER NOT NULL,
    RouteTestRunId UNIQUEIDENTIFIER NOT NULL, -- Lần chạy đạt dùng để tính độ dài giữ chỗ.
    MeasuredDurationSeconds INT NOT NULL,
    StartsAt DATETIMEOFFSET(3) NOT NULL,
    EndsAt DATETIMEOFFSET(3) NOT NULL,
    ReservedByUserId UNIQUEIDENTIFIER NOT NULL,
    ReservedAt DATETIMEOFFSET(3) NOT NULL,
    ReleasedAt DATETIMEOFFSET(3) NULL,
    ReleasedByUserId UNIQUEIDENTIFIER NULL,
    ExpectedDurationSeconds INT NULL,
    CONSTRAINT PK_TourRobotReservations PRIMARY KEY (Id),
    CONSTRAINT FK_TourRobotReservations_TourId FOREIGN KEY (TourId) REFERENCES dbo.Tours(Id),
    CONSTRAINT FK_TourRobotReservations_RobotId FOREIGN KEY (RobotId) REFERENCES dbo.Robots(Id),
    CONSTRAINT FK_TourRobotReservations_RouteTestRunId FOREIGN KEY (RouteTestRunId) REFERENCES dbo.RouteTestRuns(Id),
    CONSTRAINT FK_TourRobotReservations_ReservedByUserId FOREIGN KEY (ReservedByUserId) REFERENCES dbo.Users(Id),
    CONSTRAINT FK_TourRobotReservations_ReleasedByUserId FOREIGN KEY (ReleasedByUserId) REFERENCES dbo.Users(Id),
    CONSTRAINT CK_TourRobotReservations_Window CHECK (EndsAt > StartsAt),
    CONSTRAINT CK_TourRobotReservations_Duration CHECK (MeasuredDurationSeconds BETWEEN 1 AND 86400),
    CONSTRAINT CK_TourRobotReservations_ExpectedDuration CHECK (ExpectedDurationSeconds IS NULL OR ExpectedDurationSeconds >= MeasuredDurationSeconds),
    -- v1.17 (ADR-0047): a releaser implies a release; ReleasedByUserId NULL with ReleasedAt set means the system released it.
    CONSTRAINT CK_TourRobotReservations_Release_Actor CHECK (ReleasedByUserId IS NULL OR ReleasedAt IS NOT NULL)
);
GO
CREATE UNIQUE INDEX UX_TourRobotReservations_ActiveTour ON dbo.TourRobotReservations(TourId) WHERE ReleasedAt IS NULL;
GO
CREATE INDEX IX_TourRobotReservations_ActiveRobot ON dbo.TourRobotReservations(RobotId, StartsAt, EndsAt) WHERE ReleasedAt IS NULL;
GO

-- v1.11: POI pose-capture import receipts (ADR-0038). Append-only; one row per file in each import.
CREATE TABLE dbo.PoiImportReceipts
(
    Id UNIQUEIDENTIFIER NOT NULL,
    RequestId UNIQUEIDENTIFIER NOT NULL,
    RequestHash BINARY(32) NOT NULL,
    ImportedByUserId UNIQUEIDENTIFIER NOT NULL,
    MapVersionId UNIQUEIDENTIFIER NOT NULL,
    RobotId UNIQUEIDENTIFIER NOT NULL,
    FileName NVARCHAR(255) NOT NULL,
    FileSha256 BINARY(32) NOT NULL,
    SourcePoiId NVARCHAR(64) NOT NULL,
    Action VARCHAR(20) NOT NULL,
    Verified BIT NOT NULL,
    ProposalId UNIQUEIDENTIFIER NOT NULL,
    ProposalRevisionId UNIQUEIDENTIFIER NOT NULL,
    ImportedAt DATETIMEOFFSET(3) NOT NULL,
    CONSTRAINT PK_PoiImportReceipts PRIMARY KEY (Id),
    CONSTRAINT FK_PoiImportReceipts_ImportedByUserId FOREIGN KEY (ImportedByUserId) REFERENCES dbo.Users(Id),
    CONSTRAINT FK_PoiImportReceipts_MapVersionId FOREIGN KEY (MapVersionId) REFERENCES dbo.MapVersions(Id),
    CONSTRAINT FK_PoiImportReceipts_RobotId FOREIGN KEY (RobotId) REFERENCES dbo.Robots(Id),
    CONSTRAINT FK_PoiImportReceipts_ProposalId FOREIGN KEY (ProposalId) REFERENCES dbo.PoiProposals(Id),
    CONSTRAINT FK_PoiImportReceipts_ProposalRevisionId FOREIGN KEY (ProposalRevisionId) REFERENCES dbo.PoiProposalRevisions(Id),
    CONSTRAINT UQ_PoiImportReceipts_RequestFile UNIQUE (ImportedByUserId, RequestId, FileSha256),
    CONSTRAINT CK_PoiImportReceipts_Action CHECK (Action IN ('CREATE','NEW_REVISION','NO_CHANGE'))
);
GO
CREATE UNIQUE INDEX UX_PoiImportReceipts_MapFile ON dbo.PoiImportReceipts(MapVersionId, FileSha256) WHERE Action <> 'NO_CHANGE';
GO

-- v1.12: one robot per map area and robot deactivation (ADR-0039). MapAreas is created after Robots.
ALTER TABLE dbo.Robots WITH CHECK ADD CONSTRAINT FK_Robots_AssignedAreaKey FOREIGN KEY (AssignedAreaKey) REFERENCES dbo.MapAreas(AreaKey);
ALTER TABLE dbo.Robots WITH CHECK ADD CONSTRAINT FK_Robots_DeactivatedByUserId FOREIGN KEY (DeactivatedByUserId) REFERENCES dbo.Users(Id);
GO
CREATE UNIQUE INDEX UX_Robots_AssignedArea ON dbo.Robots(AssignedAreaKey) WHERE AssignedAreaKey IS NOT NULL;
GO

-- v1.14: lệnh điều hướng gửi robot và điểm dừng versioned của Tour (ADR-0042 §4, ADR-0043).
-- Mỗi robot có tối đa một lệnh GoTo đang mở; robot tự poll lệnh, bảng này là outbox nên không có hàng đợi riêng.
CREATE TABLE dbo.RobotCommands
(
    Id                       UNIQUEIDENTIFIER          NOT NULL, -- commandId gửi trên wire; ứng dụng cấp khi INSERT.
    RobotId                  UNIQUEIDENTIFIER          NOT NULL, -- FK tới Robots.Id; robot nhận lệnh, xác định từ xác thực robot.
    Purpose                  VARCHAR(20)               NOT NULL CONSTRAINT DF_RobotCommands_Purpose DEFAULT 'TOUR', -- TOUR | LOAD_MAP | POI_CHECK | ROUTE_TEST | MAPPING (ADR-0090).
    TourId                   UNIQUEIDENTIFIER          NULL,     -- FK tới Tours.Id; NOT NULL khi Purpose = TOUR, NULL khi Purpose <> TOUR.
    LegId                    UNIQUEIDENTIFIER          NULL,     -- GUID chặng; NOT NULL khi Purpose = TOUR, NULL khi Purpose <> TOUR.
    LegKind                  VARCHAR(10)               NULL,     -- TO_POI hoặc TO_END khi Purpose = TOUR; NULL khi Purpose <> TOUR.
    Kind                     VARCHAR(20)               NOT NULL, -- GoTo, Cancel, LoadMap, StartMapping hoặc StopMapping, đúng giá trị kind trên wire (ADR-0042 §2, ADR-0090, ADR-0092).
    TargetCommandId          UNIQUEIDENTIFIER          NULL,     -- FK tới RobotCommands.Id; Cancel trỏ tới GoTo của cùng chặng, NULL với GoTo/LoadMap.
    State                    VARCHAR(20)               NOT NULL, -- PENDING, DELIVERED, ACCEPTED, ARRIVED, FAILED, CANCELLED, REJECTED, EXPIRED, UNKNOWN, RECONCILED (ADR-0042 §3).
    IsOpen                   BIT                       NOT NULL, -- 1 khi lệnh còn mở: GoTo PENDING/DELIVERED/ACCEPTED/UNKNOWN, Cancel/LoadMap PENDING/DELIVERED/ACCEPTED; CHECK giữ khớp với State.
    Outcome                  VARCHAR(20)               NULL,     -- Kết quả cuối thật: ARRIVED, FAILED hoặc CANCELLED, bằng State khi terminal; NULL ở mọi trạng thái khác.
    RouteRevisionStopId      UNIQUEIDENTIFIER          NULL,     -- FK tới RouteRevisionStops.Id; stopId trên wire, NULL với chặng TO_END, Cancel và LoadMap.
    MapVersionId             UNIQUEIDENTIFIER          NULL,     -- FK tới MapVersions.Id; chỉ dùng với LoadMap (NULL nghĩa là gỡ bản đồ / dừng nav).
    PackageSha256            BINARY(32)                NULL,     -- Snapshot MapVersions.PackageSha256 cho LoadMap; NULL khi bỏ gán hoặc không phải LoadMap.
    MappingSessionId         UNIQUEIDENTIFIER          NULL,     -- FK tới MappingSessions.Id; chỉ StartMapping/StopMapping (ADR-0092), NULL với lệnh khác.
    MapKey                   NVARCHAR(100)             NULL,     -- Snapshot MapVersions.MapKey; NULL với Cancel hoặc LoadMap bỏ gán.
    FrameId                  NVARCHAR(100)             NULL,     -- Snapshot frame tọa độ; NULL với Cancel hoặc LoadMap bỏ gán.
    X                        DECIMAL(10,4)             NULL,     -- Tọa độ X đích, mét; NULL với Cancel và LoadMap.
    Y                        DECIMAL(10,4)             NULL,     -- Tọa độ Y đích, mét; NULL với Cancel và LoadMap.
    Yaw                      DECIMAL(9,6)              NULL,     -- Góc hướng đích, radian; NULL với Cancel và LoadMap.
    IssuedAt                 DATETIMEOFFSET(3)         NOT NULL, -- Thời điểm backend tạo lệnh, UTC.
    AcceptBy                 DATETIMEOFFSET(3)         NULL,     -- Hạn robot nhận GoTo, UTC; NULL với Cancel và LoadMap.
    IssuedByUserId           UNIQUEIDENTIFIER          NULL,     -- FK tới Users.Id; Staff yêu cầu lệnh, NULL khi hệ thống tự tạo.
    DeliveredAt              DATETIMEOFFSET(3)         NULL,     -- Thời điểm giao qua poll, UTC; NULL khi PENDING/EXPIRED (hoặc LoadMap bị hủy trước khi giao).
    DeliveredStreamId        UNIQUEIDENTIFIER          NULL,     -- Stream Fleet Sync đã nhận lệnh; kết quả chỉ hợp lệ từ đúng stream này. NULL khi chưa giao.
    AcceptedAt               DATETIMEOFFSET(3)         NULL,     -- Thời điểm robot báo ACCEPTED, UTC; có thể NULL khi kết quả terminal tới trước.
    CompletedAt              DATETIMEOFFSET(3)         NULL,     -- Thời điểm lệnh rời trạng thái đang chạy (terminal, REJECTED, EXPIRED, UNKNOWN, RECONCILED), UTC.
    ReasonCode               NVARCHAR(100)             NULL,     -- Mã lý do UPPER_SNAKE từ robot hoặc backend (MAP_MISMATCH, BUSY, EXPIRED, WITHDRAWN, LOAD_TIMEOUT...); NULL nếu không có.
    ResolvedByUserId         UNIQUEIDENTIFIER          NULL,     -- FK tới Users.Id; Operator đối soát lệnh UNKNOWN, chỉ có khi RECONCILED.
    ResolvedAt               DATETIMEOFFSET(3)         NULL,     -- Thời điểm đối soát, UTC; chỉ có khi RECONCILED.
    ResolutionNote           NVARCHAR(1000)            NULL,     -- Lý do đối soát; chỉ có khi RECONCILED, kết quả thật vẫn coi là không xác định.
    RowVersion               ROWVERSION                NOT NULL, -- Token đồng thời do SQL Server tự đổi khi ghi.

    CONSTRAINT PK_RobotCommands PRIMARY KEY (Id),
    CONSTRAINT FK_RobotCommands_RobotId FOREIGN KEY (RobotId) REFERENCES dbo.Robots(Id),
    CONSTRAINT FK_RobotCommands_TourId FOREIGN KEY (TourId) REFERENCES dbo.Tours(Id),
    CONSTRAINT FK_RobotCommands_MapVersionId FOREIGN KEY (MapVersionId) REFERENCES dbo.MapVersions(Id),
    CONSTRAINT FK_RobotCommands_TargetCommandId FOREIGN KEY (TargetCommandId) REFERENCES dbo.RobotCommands(Id),
    CONSTRAINT FK_RobotCommands_RouteRevisionStopId FOREIGN KEY (RouteRevisionStopId) REFERENCES dbo.RouteRevisionStops(Id),
    CONSTRAINT FK_RobotCommands_IssuedByUserId FOREIGN KEY (IssuedByUserId) REFERENCES dbo.Users(Id),
    CONSTRAINT FK_RobotCommands_ResolvedByUserId FOREIGN KEY (ResolvedByUserId) REFERENCES dbo.Users(Id),
    CONSTRAINT CK_RobotCommands_Purpose CHECK (Purpose IN ('TOUR','LOAD_MAP','POI_CHECK','ROUTE_TEST','MAPPING','NAV')),
    CONSTRAINT CK_RobotCommands_PurposeTour CHECK
        ((Purpose = 'TOUR' AND TourId IS NOT NULL AND LegId IS NOT NULL AND LegKind IS NOT NULL)
         OR (Purpose <> 'TOUR' AND TourId IS NULL AND LegId IS NULL AND LegKind IS NULL)),
    CONSTRAINT CK_RobotCommands_Kind CHECK (Kind IN ('GoTo','Cancel','LoadMap','StartMapping','StopMapping','StartNav','StopNav','SetInitialPose')),
    CONSTRAINT CK_RobotCommands_LegKind CHECK (LegKind IS NULL OR LegKind IN ('TO_POI','TO_END')),
    CONSTRAINT CK_RobotCommands_State CHECK (State IN ('PENDING','DELIVERED','ACCEPTED','ARRIVED','FAILED','CANCELLED','REJECTED','EXPIRED','UNKNOWN','RECONCILED')),
    CONSTRAINT CK_RobotCommands_CancelState CHECK (Kind <> 'Cancel' OR State IN ('PENDING','DELIVERED','ACCEPTED','REJECTED','EXPIRED','UNKNOWN')),
    CONSTRAINT CK_RobotCommands_Target CHECK
        ((Kind = 'GoTo' AND Purpose = 'TOUR' AND TargetCommandId IS NULL AND MapVersionId IS NULL AND PackageSha256 IS NULL AND MappingSessionId IS NULL
            AND MapKey IS NOT NULL AND FrameId IS NOT NULL AND X IS NOT NULL AND Y IS NOT NULL AND Yaw IS NOT NULL AND AcceptBy IS NOT NULL)
         OR (Kind = 'GoTo' AND Purpose IN ('POI_CHECK','ROUTE_TEST') AND TargetCommandId IS NULL AND MapVersionId IS NULL AND PackageSha256 IS NULL AND MappingSessionId IS NULL AND RouteRevisionStopId IS NULL
            AND MapKey IS NOT NULL AND FrameId IS NOT NULL AND X IS NOT NULL AND Y IS NOT NULL AND Yaw IS NOT NULL AND AcceptBy IS NOT NULL)
         OR (Kind = 'Cancel' AND Purpose IN ('TOUR','POI_CHECK','ROUTE_TEST') AND TargetCommandId IS NOT NULL AND MapVersionId IS NULL AND PackageSha256 IS NULL AND MappingSessionId IS NULL
            AND MapKey IS NULL AND FrameId IS NULL AND X IS NULL AND Y IS NULL AND Yaw IS NULL AND AcceptBy IS NULL AND RouteRevisionStopId IS NULL)
         OR (Kind = 'LoadMap' AND Purpose = 'LOAD_MAP' AND TargetCommandId IS NULL AND RouteRevisionStopId IS NULL AND MappingSessionId IS NULL
            AND X IS NULL AND Y IS NULL AND Yaw IS NULL AND AcceptBy IS NULL
            AND ((MapVersionId IS NOT NULL AND MapKey IS NOT NULL AND FrameId IS NOT NULL AND PackageSha256 IS NOT NULL)
                 OR (MapVersionId IS NULL AND MapKey IS NULL AND FrameId IS NULL AND PackageSha256 IS NULL)))
         OR (Kind IN ('StartMapping','StopMapping') AND Purpose = 'MAPPING' AND MappingSessionId IS NOT NULL
            AND TargetCommandId IS NULL AND RouteRevisionStopId IS NULL AND MapVersionId IS NULL AND PackageSha256 IS NULL
            AND MapKey IS NULL AND FrameId IS NULL AND X IS NULL AND Y IS NULL AND Yaw IS NULL AND AcceptBy IS NULL)
         OR (Kind IN ('StartNav','StopNav') AND Purpose = 'NAV' AND MappingSessionId IS NULL
            AND TargetCommandId IS NULL AND RouteRevisionStopId IS NULL AND MapVersionId IS NULL AND PackageSha256 IS NULL
            AND MapKey IS NULL AND FrameId IS NULL AND X IS NULL AND Y IS NULL AND Yaw IS NULL AND AcceptBy IS NULL)
         OR (Kind = 'SetInitialPose' AND Purpose = 'NAV' AND MappingSessionId IS NULL
            AND TargetCommandId IS NULL AND RouteRevisionStopId IS NULL AND MapVersionId IS NULL AND PackageSha256 IS NULL
            AND MapKey IS NOT NULL AND FrameId IS NOT NULL AND X IS NOT NULL AND Y IS NOT NULL AND Yaw IS NOT NULL AND AcceptBy IS NULL)),
    CONSTRAINT CK_RobotCommands_Stop CHECK
        (Kind <> 'GoTo' OR Purpose <> 'TOUR' OR (LegKind = 'TO_POI' AND RouteRevisionStopId IS NOT NULL) OR (LegKind = 'TO_END' AND RouteRevisionStopId IS NULL)),
    CONSTRAINT CK_RobotCommands_AcceptBy CHECK (AcceptBy IS NULL OR AcceptBy > IssuedAt),
    CONSTRAINT CK_RobotCommands_IsOpen CHECK (IsOpen = CASE
        WHEN Kind = 'GoTo' AND State IN ('PENDING','DELIVERED','ACCEPTED','UNKNOWN') THEN 1
        WHEN Kind = 'Cancel' AND State IN ('PENDING','DELIVERED','ACCEPTED') THEN 1
        WHEN Kind IN ('LoadMap','StartMapping','StopMapping','StartNav','StopNav','SetInitialPose') AND State IN ('PENDING','DELIVERED','ACCEPTED') THEN 1
        ELSE 0 END),
    CONSTRAINT CK_RobotCommands_Outcome CHECK
        ((State IN ('ARRIVED','FAILED','CANCELLED') AND Outcome IS NOT NULL AND Outcome = State)
         OR (State NOT IN ('ARRIVED','FAILED','CANCELLED') AND Outcome IS NULL)),
    CONSTRAINT CK_RobotCommands_Delivery CHECK
        ((State IN ('PENDING','EXPIRED') AND DeliveredStreamId IS NULL AND DeliveredAt IS NULL)
         OR (Kind IN ('LoadMap','StartMapping','StopMapping','StartNav','StopNav','SetInitialPose') AND State = 'CANCELLED' AND ((DeliveredStreamId IS NULL AND DeliveredAt IS NULL) OR (DeliveredStreamId IS NOT NULL AND DeliveredAt IS NOT NULL)))
         OR (State NOT IN ('PENDING','EXPIRED') AND DeliveredStreamId IS NOT NULL AND DeliveredAt IS NOT NULL)),
    CONSTRAINT CK_RobotCommands_Accepted CHECK
        ((State = 'ACCEPTED' AND AcceptedAt IS NOT NULL)
         OR (State IN ('PENDING','DELIVERED','EXPIRED','REJECTED') AND AcceptedAt IS NULL)
         OR State IN ('ARRIVED','FAILED','CANCELLED','UNKNOWN','RECONCILED')),
    CONSTRAINT CK_RobotCommands_Completed CHECK
        ((State IN ('PENDING','DELIVERED','ACCEPTED') AND CompletedAt IS NULL)
         OR (State NOT IN ('PENDING','DELIVERED','ACCEPTED') AND CompletedAt IS NOT NULL)),
    CONSTRAINT CK_RobotCommands_Resolution CHECK
        ((State = 'RECONCILED' AND ResolvedByUserId IS NOT NULL AND ResolvedAt IS NOT NULL
            AND ResolutionNote IS NOT NULL AND LEN(LTRIM(RTRIM(ResolutionNote))) > 0)
         OR (State <> 'RECONCILED' AND ResolvedByUserId IS NULL AND ResolvedAt IS NULL AND ResolutionNote IS NULL))
);
GO
-- Một lệnh chính (GoTo, LoadMap, StartMapping hoặc StopMapping) đang mở mỗi robot; một Cancel đang mở mỗi chặng; một GoTo mỗi chặng (thử lại là chặng mới).
CREATE UNIQUE INDEX UX_RobotCommands_OneOpenPrimary ON dbo.RobotCommands(RobotId) WHERE Kind <> 'Cancel' AND IsOpen = 1;
GO
CREATE UNIQUE INDEX UX_RobotCommands_OneOpenCancelPerLeg ON dbo.RobotCommands(TourId, LegId) WHERE Kind = 'Cancel' AND Purpose = 'TOUR' AND IsOpen = 1;
GO
CREATE UNIQUE INDEX UX_RobotCommands_OneGoToPerLeg ON dbo.RobotCommands(TourId, LegId) WHERE Kind = 'GoTo' AND Purpose = 'TOUR';
GO
CREATE UNIQUE INDEX UX_RobotCommands_OneOpenCancelPerTarget ON dbo.RobotCommands(TargetCommandId) WHERE Kind = 'Cancel' AND IsOpen = 1 AND TargetCommandId IS NOT NULL;
GO
-- Poll theo robot, sweeper theo trạng thái/hạn, đọc theo Tour và tra Cancel theo GoTo.
CREATE INDEX IX_RobotCommands_RobotOpen ON dbo.RobotCommands(RobotId, IssuedAt) WHERE IsOpen = 1;
GO
CREATE INDEX IX_RobotCommands_Sweep ON dbo.RobotCommands(State, AcceptBy) WHERE IsOpen = 1;
GO
CREATE INDEX IX_RobotCommands_Tour ON dbo.RobotCommands(TourId, IssuedAt);
GO
CREATE INDEX IX_RobotCommands_TargetCommand ON dbo.RobotCommands(TargetCommandId) WHERE TargetCommandId IS NOT NULL;
GO
ALTER TABLE dbo.Tours ADD
    CurrentRevisionStopId UNIQUEIDENTIFIER NULL, -- FK tới RouteRevisionStops.Id; điểm dừng đích/hiện tại của Tour versioned; NULL ở Tour kiểu cũ.
    LastArrivedRevisionStopId UNIQUEIDENTIFIER NULL; -- FK tới RouteRevisionStops.Id; điểm dừng versioned tới gần nhất; NULL ở Tour kiểu cũ.
GO
-- Tour versioned dùng cột RevisionStop, Tour kiểu cũ dùng cột RouteStop (ADR-0043 D9).
ALTER TABLE dbo.Tours WITH CHECK ADD
    CONSTRAINT FK_Tours_CurrentRevisionStopId FOREIGN KEY (CurrentRevisionStopId) REFERENCES dbo.RouteRevisionStops(Id),
    CONSTRAINT FK_Tours_LastArrivedRevisionStopId FOREIGN KEY (LastArrivedRevisionStopId) REFERENCES dbo.RouteRevisionStops(Id),
    CONSTRAINT CK_Tours_StopColumns_ByTarget CHECK
        ((RouteRevisionId IS NULL AND CurrentRevisionStopId IS NULL AND LastArrivedRevisionStopId IS NULL)
         OR (RouteRevisionId IS NOT NULL AND CurrentRouteStopId IS NULL AND LastArrivedRouteStopId IS NULL));
GO
-- v1.16: Admin khoá cả một ngày hoặc một ca trong ngày (docs/lich-tour-theo-ca.md §5). Gỡ khoá giữ lại dòng và ghi người gỡ.
CREATE TABLE dbo.TourScheduleBlocks
(
    Id UNIQUEIDENTIFIER NOT NULL,
    BlockDate DATE NOT NULL, -- Ngày theo giờ Việt Nam (+07:00).
    ShiftCode VARCHAR(20) NULL, -- Mã ca trong Tours:Shifts; NULL nghĩa là khoá cả ngày.
    Reason NVARCHAR(500) NOT NULL,
    CreatedByUserId UNIQUEIDENTIFIER NOT NULL,
    CreatedAt DATETIMEOFFSET(3) NOT NULL,
    RemovedByUserId UNIQUEIDENTIFIER NULL,
    RemovedAt DATETIMEOFFSET(3) NULL,
    CONSTRAINT PK_TourScheduleBlocks PRIMARY KEY (Id),
    CONSTRAINT FK_TourScheduleBlocks_CreatedByUserId FOREIGN KEY (CreatedByUserId) REFERENCES dbo.Users(Id),
    CONSTRAINT FK_TourScheduleBlocks_RemovedByUserId FOREIGN KEY (RemovedByUserId) REFERENCES dbo.Users(Id),
    CONSTRAINT CK_TourScheduleBlocks_Reason CHECK (LEN(LTRIM(RTRIM(Reason))) > 0),
    CONSTRAINT CK_TourScheduleBlocks_ShiftCode CHECK (ShiftCode IS NULL OR LEN(LTRIM(RTRIM(ShiftCode))) > 0),
    CONSTRAINT CK_TourScheduleBlocks_Removal_Complete CHECK
        ((RemovedAt IS NULL AND RemovedByUserId IS NULL) OR (RemovedAt IS NOT NULL AND RemovedByUserId IS NOT NULL))
);
GO
-- Tối đa một khoá đang hiệu lực cho mỗi ngày/ca; NULL (cả ngày) cũng chỉ một dòng. Việc không cho vừa khoá cả ngày
-- vừa khoá ca lẻ cùng ngày được kiểm dưới khoá ngày của ứng dụng (sp_getapplock tour-schedule-date:<ngày>).
CREATE UNIQUE INDEX UX_TourScheduleBlocks_Active ON dbo.TourScheduleBlocks(BlockDate, ShiftCode) WHERE RemovedAt IS NULL;
GO

-- v1.18: sức chứa của Tour (ADR-0048); ghế đang giữ là các dòng PENDING + ACCEPTED còn hoạt động.
ALTER TABLE dbo.Tours ADD Capacity INT NOT NULL CONSTRAINT DF_Tours_Capacity DEFAULT (20);
GO
ALTER TABLE dbo.Tours WITH CHECK ADD CONSTRAINT CK_Tours_Capacity CHECK (Capacity BETWEEN 1 AND 40);
GO

-- v1.19: Tour ngắn hạn (ADR-0050). 1 = bỏ mốc 72h/48h/24h, Staff chốt danh sách bằng READY; điều kiện Start giữ nguyên.
ALTER TABLE dbo.Tours ADD IsShortNotice BIT NOT NULL CONSTRAINT DF_Tours_IsShortNotice DEFAULT (0);
GO

-- v1.20: Staff ẩn mềm một đề xuất POI chưa từng đạt kiểm chứng (ADR-0051). Không xoá dòng nào; revision,
-- lượt gửi, kết quả kiểm chứng và receipt nhập tệp vẫn giữ nguyên làm lịch sử.
ALTER TABLE dbo.PoiProposals ADD DiscardedAt DATETIMEOFFSET(3) NULL, DiscardedByUserId UNIQUEIDENTIFIER NULL;
GO
ALTER TABLE dbo.PoiProposals WITH CHECK ADD CONSTRAINT FK_PoiProposals_DiscardedByUserId
    FOREIGN KEY (DiscardedByUserId) REFERENCES dbo.Users(Id);
GO
ALTER TABLE dbo.PoiProposals WITH CHECK ADD CONSTRAINT CK_PoiProposals_Discard_Complete CHECK
    ((DiscardedAt IS NULL AND DiscardedByUserId IS NULL) OR (DiscardedAt IS NOT NULL AND DiscardedByUserId IS NOT NULL));
GO

-- v1.23: Staff ngừng sử dụng một POI (ADR-0062). Không xoá dòng nào; revision, thuyết minh, tuyến và Tour đã dùng POI
-- vẫn giữ nguyên làm lịch sử. Hai cột cùng có giá trị hoặc cùng NULL.
ALTER TABLE dbo.PoiProposals ADD RetiredAt DATETIMEOFFSET(3) NULL, RetiredByUserId UNIQUEIDENTIFIER NULL;
GO
ALTER TABLE dbo.PoiProposals WITH CHECK ADD CONSTRAINT FK_PoiProposals_RetiredByUserId
    FOREIGN KEY (RetiredByUserId) REFERENCES dbo.Users(Id);
GO
ALTER TABLE dbo.PoiProposals WITH CHECK ADD CONSTRAINT CK_PoiProposals_Retirement_Complete CHECK
    ((RetiredAt IS NULL AND RetiredByUserId IS NULL) OR (RetiredAt IS NOT NULL AND RetiredByUserId IS NOT NULL));
GO

-- v1.24: ảnh đại diện của tài khoản (ADR-0064). Link HTTPS tới ảnh đã tải lên Cloudinary; NULL khi chưa có ảnh.
-- Ứng dụng chỉ nhận link do chính lượt tải của tài khoản đó tạo ra.
ALTER TABLE dbo.Users ADD AvatarUrl NVARCHAR(1000) NULL;
GO
ALTER TABLE dbo.Users WITH CHECK ADD CONSTRAINT CK_Users_AvatarUrlHttps CHECK (AvatarUrl IS NULL OR AvatarUrl LIKE N'https://%');
GO

-- v1.21: Kỹ thuật ngừng sử dụng một phiên bản bản đồ (ADR-0041). Không xoá dòng nào; POI, tuyến, Tour và kết quả
-- kiểm tra trên phiên bản đó vẫn giữ nguyên. Ba cột cùng có giá trị hoặc cùng NULL; "Mở lại" đặt lại cả ba về NULL.
ALTER TABLE dbo.MapVersions ADD RetiredAt DATETIMEOFFSET(3) NULL, RetiredByUserId UNIQUEIDENTIFIER NULL,
    RetirementReason NVARCHAR(500) NULL;
GO
ALTER TABLE dbo.MapVersions WITH CHECK ADD CONSTRAINT FK_MapVersions_RetiredByUserId
    FOREIGN KEY (RetiredByUserId) REFERENCES dbo.Users(Id);
GO
ALTER TABLE dbo.MapVersions WITH CHECK ADD CONSTRAINT CK_MapVersions_Retirement_Complete CHECK
    ((RetiredAt IS NULL AND RetiredByUserId IS NULL AND RetirementReason IS NULL)
     OR (RetiredAt IS NOT NULL AND RetiredByUserId IS NOT NULL AND RetirementReason IS NOT NULL));
GO

-- v1.22: Thuyết minh POI là nội dung có phiên bản riêng của đề xuất POI, Staff khác người sửa cuối duyệt (ADR-0060).
-- Tối đa một DRAFT và một APPROVED mỗi POI; bản APPROVED không sửa, duyệt bản mới chuyển bản cũ sang SUPERSEDED.
-- Hai cột NarrationText/FallbackVideoUrl trên PoiProposalRevisions giữ nguyên nhưng không còn được ghi.
CREATE TABLE dbo.PoiNarrationRevisions
(
    Id                  UNIQUEIDENTIFIER    NOT NULL,
    ProposalId          UNIQUEIDENTIFIER    NOT NULL,
    RevisionNumber      INT                 NOT NULL,
    NarrationText       NVARCHAR(4000)      NOT NULL,
    FallbackVideoUrl    NVARCHAR(2048)      NULL,
    State               NVARCHAR(20)        NOT NULL,
    CreatedByUserId     UNIQUEIDENTIFIER    NOT NULL,
    CreatedAt           DATETIMEOFFSET(3)   NOT NULL,
    LastEditedByUserId  UNIQUEIDENTIFIER    NOT NULL,
    LastEditedAt        DATETIMEOFFSET(3)   NOT NULL,
    ApprovedByUserId    UNIQUEIDENTIFIER    NULL,
    ApprovedAt          DATETIMEOFFSET(3)   NULL,
    RowVersion          ROWVERSION          NOT NULL,
    CONSTRAINT PK_PoiNarrationRevisions PRIMARY KEY (Id),
    CONSTRAINT FK_PoiNarrationRevisions_ProposalId FOREIGN KEY (ProposalId) REFERENCES dbo.PoiProposals(Id),
    CONSTRAINT FK_PoiNarrationRevisions_CreatedByUserId FOREIGN KEY (CreatedByUserId) REFERENCES dbo.Users(Id),
    CONSTRAINT FK_PoiNarrationRevisions_LastEditedByUserId FOREIGN KEY (LastEditedByUserId) REFERENCES dbo.Users(Id),
    CONSTRAINT FK_PoiNarrationRevisions_ApprovedByUserId FOREIGN KEY (ApprovedByUserId) REFERENCES dbo.Users(Id),
    CONSTRAINT UQ_PoiNarrationRevisions_Number UNIQUE (ProposalId, RevisionNumber),
    CONSTRAINT CK_PoiNarrationRevisions_Number CHECK (RevisionNumber > 0),
    CONSTRAINT CK_PoiNarrationRevisions_State CHECK (State IN (N'DRAFT', N'APPROVED', N'SUPERSEDED', N'DISCARDED')),
    CONSTRAINT CK_PoiNarrationRevisions_Text CHECK (LEN(LTRIM(RTRIM(NarrationText))) > 0),
    CONSTRAINT CK_PoiNarrationRevisions_FallbackVideoHttps CHECK (FallbackVideoUrl IS NULL OR FallbackVideoUrl LIKE N'https://%'),
    CONSTRAINT CK_PoiNarrationRevisions_Approval CHECK
        ((State IN (N'DRAFT', N'DISCARDED') AND ApprovedByUserId IS NULL AND ApprovedAt IS NULL)
         OR (State IN (N'APPROVED', N'SUPERSEDED') AND ApprovedByUserId IS NOT NULL AND ApprovedAt IS NOT NULL)),
    CONSTRAINT CK_PoiNarrationRevisions_NotSelfApproved CHECK (ApprovedByUserId IS NULL OR ApprovedByUserId <> LastEditedByUserId)
);
GO
CREATE UNIQUE INDEX UX_PoiNarrationRevisions_Draft ON dbo.PoiNarrationRevisions(ProposalId) WHERE State = N'DRAFT';
GO
CREATE UNIQUE INDEX UX_PoiNarrationRevisions_Approved ON dbo.PoiNarrationRevisions(ProposalId) WHERE State = N'APPROVED';
GO

-- Biên nhận idempotency chỉ ghi thêm: một requestId của một người dùng ứng với đúng một nội dung yêu cầu.
CREATE TABLE dbo.PoiNarrationRequestReceipts
(
    Id                  UNIQUEIDENTIFIER    NOT NULL,
    ActorUserId         UNIQUEIDENTIFIER    NOT NULL,
    RequestId           UNIQUEIDENTIFIER    NOT NULL,
    RequestHash         BINARY(32)          NOT NULL,
    Operation           NVARCHAR(20)        NOT NULL,
    NarrationRevisionId UNIQUEIDENTIFIER    NOT NULL,
    CreatedAt           DATETIMEOFFSET(3)   NOT NULL,
    CONSTRAINT PK_PoiNarrationRequestReceipts PRIMARY KEY (Id),
    CONSTRAINT FK_PoiNarrationRequestReceipts_ActorUserId FOREIGN KEY (ActorUserId) REFERENCES dbo.Users(Id),
    CONSTRAINT FK_PoiNarrationRequestReceipts_NarrationRevisionId FOREIGN KEY (NarrationRevisionId) REFERENCES dbo.PoiNarrationRevisions(Id),
    CONSTRAINT UQ_PoiNarrationRequestReceipts_Request UNIQUE (ActorUserId, RequestId),
    CONSTRAINT CK_PoiNarrationRequestReceipts_Operation CHECK (Operation IN (N'CREATE', N'EDIT', N'APPROVE', N'DISCARD'))
);
GO

-- Điểm dừng của route revision ghi lại bản thuyết minh đã duyệt được chụp; NULL ở các dòng trước v1.22.
ALTER TABLE dbo.RouteRevisionStops ADD NarrationRevisionId UNIQUEIDENTIFIER NULL;
GO
ALTER TABLE dbo.RouteRevisionStops WITH CHECK ADD CONSTRAINT FK_RouteRevisionStops_NarrationRevisionId
    FOREIGN KEY (NarrationRevisionId) REFERENCES dbo.PoiNarrationRevisions(Id);
GO

-- v1.26: Viewer bình chọn POI tiếp theo tại mỗi điểm dừng (ADR-0065, Workflow C). Không xoá dòng nào; các bảng
-- BranchRequests/TourAllowedBranches giữ nguyên làm bảng cũ không có runtime.
-- Cờ "Cho Viewer chọn điểm tiếp theo" của một route revision; ghi một lần khi lưu revision, 0 ở các revision cũ.
ALTER TABLE dbo.RouteRevisions ADD ViewerChoosesNextStop BIT NOT NULL
    CONSTRAINT DF_RouteRevisions_ViewerChoosesNextStop DEFAULT (0);
GO
-- Mảng JSON các RouteRevisionStops.Id theo thứ tự robot đã chạy trong lượt kiểm tra; NULL ở route không bình chọn.
ALTER TABLE dbo.RouteTestRuns ADD TraversedStopIdsJson NVARCHAR(1000) NULL;
GO
ALTER TABLE dbo.RouteTestRuns WITH CHECK ADD CONSTRAINT CK_RouteTestRuns_TraversedStopIdsJson CHECK
    (TraversedStopIdsJson IS NULL OR ISJSON(TraversedStopIdsJson) = 1);
GO

-- Mỗi POI mà một Tour bình chọn đã đến (ARRIVED) hoặc bỏ qua (SKIPPED), đúng một dòng mỗi POI. Id của lượt đến bằng
-- Tours.CurrentStopVisitId. Cột phiếu: BallotClosesAt NULL khi không mở phiếu; khi đóng phiếu, server ghi
-- BallotClosedAt và POI được chọn cùng lý do, số phiếu trong một transaction.
CREATE TABLE dbo.TourStopVisits
(
    Id                   UNIQUEIDENTIFIER   NOT NULL,
    TourId               UNIQUEIDENTIFIER   NOT NULL,
    RouteRevisionStopId  UNIQUEIDENTIFIER   NOT NULL,
    Outcome              VARCHAR(10)        NOT NULL, -- ARRIVED, SKIPPED.
    OccurredAt           DATETIMEOFFSET(3)  NOT NULL,
    BallotClosesAt       DATETIMEOFFSET(3)  NULL,
    BallotClosedAt       DATETIMEOFFSET(3)  NULL,
    ChosenRevisionStopId UNIQUEIDENTIFIER   NULL,
    ChosenReason         VARCHAR(20)        NULL, -- VOTE, TIE_DEFAULT, NO_VOTES, LOCKED_FALLBACK, SINGLE_CANDIDATE.
    ChosenVoteCount      INT                NULL,
    CONSTRAINT PK_TourStopVisits PRIMARY KEY (Id),
    CONSTRAINT FK_TourStopVisits_TourId FOREIGN KEY (TourId) REFERENCES dbo.Tours(Id),
    CONSTRAINT FK_TourStopVisits_RouteRevisionStopId FOREIGN KEY (RouteRevisionStopId) REFERENCES dbo.RouteRevisionStops(Id),
    CONSTRAINT FK_TourStopVisits_ChosenRevisionStopId FOREIGN KEY (ChosenRevisionStopId) REFERENCES dbo.RouteRevisionStops(Id),
    CONSTRAINT UQ_TourStopVisits_TourStop UNIQUE (TourId, RouteRevisionStopId),
    CONSTRAINT CK_TourStopVisits_Outcome CHECK (Outcome IN ('ARRIVED', 'SKIPPED')),
    CONSTRAINT CK_TourStopVisits_ChosenReason CHECK (ChosenReason IS NULL OR ChosenReason IN
        ('VOTE', 'TIE_DEFAULT', 'NO_VOTES', 'LOCKED_FALLBACK', 'SINGLE_CANDIDATE')),
    -- POI được chọn và lý do luôn đi cùng nhau; số phiếu chỉ có khi đã chọn và không âm.
    CONSTRAINT CK_TourStopVisits_Choice_Complete CHECK
        ((ChosenRevisionStopId IS NULL AND ChosenReason IS NULL AND ChosenVoteCount IS NULL)
         OR (ChosenRevisionStopId IS NOT NULL AND ChosenReason IS NOT NULL
             AND (ChosenVoteCount IS NULL OR ChosenVoteCount >= 0))),
    CONSTRAINT CK_TourStopVisits_ChosenNotSelf CHECK (ChosenRevisionStopId IS NULL OR ChosenRevisionStopId <> RouteRevisionStopId),
    -- Chỉ đóng được phiếu đã mở; các lý do theo phiếu chỉ có sau khi phiếu đóng.
    CONSTRAINT CK_TourStopVisits_BallotClosed CHECK (BallotClosedAt IS NULL OR BallotClosesAt IS NOT NULL),
    CONSTRAINT CK_TourStopVisits_BallotReason CHECK
        (ChosenReason IS NULL OR ChosenReason NOT IN ('VOTE', 'TIE_DEFAULT', 'NO_VOTES') OR BallotClosedAt IS NOT NULL),
    -- POI bị bỏ qua không mở phiếu và không chọn điểm tiếp theo.
    CONSTRAINT CK_TourStopVisits_SkippedNoBallot CHECK
        (Outcome = 'ARRIVED' OR (BallotClosesAt IS NULL AND BallotClosedAt IS NULL AND ChosenRevisionStopId IS NULL))
);
GO

-- Một phiếu cho mỗi dòng mời (roster row) trong mỗi lượt phiếu; đổi phiếu cập nhật dòng này. RouteRevisionStopId
-- về NULL khi POI được chọn bị khoá giữa lượt phiếu. Runtime không bao giờ xoá phiếu.
CREATE TABLE dbo.TourStopVotes
(
    Id                  UNIQUEIDENTIFIER   NOT NULL,
    TourId              UNIQUEIDENTIFIER   NOT NULL,
    StopVisitId         UNIQUEIDENTIFIER   NOT NULL,
    RosterRowId         UNIQUEIDENTIFIER   NOT NULL,
    RouteRevisionStopId UNIQUEIDENTIFIER   NULL,
    VotedAt             DATETIMEOFFSET(3)  NOT NULL,
    UpdatedAt           DATETIMEOFFSET(3)  NOT NULL,
    CONSTRAINT PK_TourStopVotes PRIMARY KEY (Id),
    CONSTRAINT FK_TourStopVotes_TourId FOREIGN KEY (TourId) REFERENCES dbo.Tours(Id),
    CONSTRAINT FK_TourStopVotes_StopVisitId FOREIGN KEY (StopVisitId) REFERENCES dbo.TourStopVisits(Id),
    CONSTRAINT FK_TourStopVotes_RosterRowId FOREIGN KEY (RosterRowId) REFERENCES dbo.RosterRows(Id),
    CONSTRAINT FK_TourStopVotes_RouteRevisionStopId FOREIGN KEY (RouteRevisionStopId) REFERENCES dbo.RouteRevisionStops(Id),
    CONSTRAINT UQ_TourStopVotes_VisitRow UNIQUE (StopVisitId, RosterRowId),
    CONSTRAINT CK_TourStopVotes_UpdatedAfterVoted CHECK (UpdatedAt >= VotedAt)
);
GO

-- Operator khoá / mở khoá một POI chưa đến, luôn kèm lý do mọi Viewer đều thấy. Mở khoá giữ lại dòng và ghi người,
-- thời điểm, lý do mở; tối đa một khoá đang hiệu lực cho mỗi POI của Tour.
CREATE TABLE dbo.TourStopLocks
(
    Id                  UNIQUEIDENTIFIER   NOT NULL,
    TourId              UNIQUEIDENTIFIER   NOT NULL,
    RouteRevisionStopId UNIQUEIDENTIFIER   NOT NULL,
    Reason              NVARCHAR(500)      NOT NULL,
    LockedByUserId      UNIQUEIDENTIFIER   NOT NULL,
    LockedAt            DATETIMEOFFSET(3)  NOT NULL,
    UnlockedByUserId    UNIQUEIDENTIFIER   NULL,
    UnlockedAt          DATETIMEOFFSET(3)  NULL,
    UnlockReason        NVARCHAR(500)      NULL,
    CONSTRAINT PK_TourStopLocks PRIMARY KEY (Id),
    CONSTRAINT FK_TourStopLocks_TourId FOREIGN KEY (TourId) REFERENCES dbo.Tours(Id),
    CONSTRAINT FK_TourStopLocks_RouteRevisionStopId FOREIGN KEY (RouteRevisionStopId) REFERENCES dbo.RouteRevisionStops(Id),
    CONSTRAINT FK_TourStopLocks_LockedByUserId FOREIGN KEY (LockedByUserId) REFERENCES dbo.Users(Id),
    CONSTRAINT FK_TourStopLocks_UnlockedByUserId FOREIGN KEY (UnlockedByUserId) REFERENCES dbo.Users(Id),
    CONSTRAINT CK_TourStopLocks_Reason CHECK (LEN(LTRIM(RTRIM(Reason))) > 0),
    CONSTRAINT CK_TourStopLocks_Unlock_Complete CHECK
        ((UnlockedAt IS NULL AND UnlockedByUserId IS NULL AND UnlockReason IS NULL)
         OR (UnlockedAt IS NOT NULL AND UnlockedByUserId IS NOT NULL AND UnlockReason IS NOT NULL
             AND LEN(LTRIM(RTRIM(UnlockReason))) > 0 AND UnlockedAt >= LockedAt))
);
GO
CREATE UNIQUE INDEX UX_TourStopLocks_Active ON dbo.TourStopLocks(TourId, RouteRevisionStopId) WHERE UnlockedAt IS NULL;
GO

-- ADR-0073: durable Operator console contact, without changing Tours.RowVersion.
CREATE TABLE dbo.TourOperatorPresence
(
    TourId UNIQUEIDENTIFIER NOT NULL,
    LastSeenAt DATETIMEOFFSET(3) NULL,
    CONSTRAINT PK_TourOperatorPresence PRIMARY KEY (TourId),
    CONSTRAINT FK_TourOperatorPresence_TourId FOREIGN KEY (TourId) REFERENCES dbo.Tours(Id)
);
GO

-- v1.27 (ADR-0078): Technical evidence photos for map deployment checks, POI verification and route test runs.
-- Three nullable NVARCHAR(2000) JSON array columns with ISJSON CHECKs; no existing row changes.
ALTER TABLE dbo.MapDeploymentChecks ADD EvidencePhotoUrlsJson NVARCHAR(2000) NULL;
GO
ALTER TABLE dbo.MapDeploymentChecks WITH CHECK ADD CONSTRAINT CK_MapDeploymentChecks_EvidencePhotoUrlsJson CHECK
    (EvidencePhotoUrlsJson IS NULL OR ISJSON(EvidencePhotoUrlsJson) = 1);
GO

ALTER TABLE dbo.PoiVerificationRecords ADD EvidencePhotoUrlsJson NVARCHAR(2000) NULL;
GO
ALTER TABLE dbo.PoiVerificationRecords WITH CHECK ADD CONSTRAINT CK_PoiVerificationRecords_EvidencePhotoUrlsJson CHECK
    (EvidencePhotoUrlsJson IS NULL OR ISJSON(EvidencePhotoUrlsJson) = 1);
GO

ALTER TABLE dbo.RouteTestRuns ADD EvidencePhotoUrlsJson NVARCHAR(2000) NULL;
GO
ALTER TABLE dbo.RouteTestRuns WITH CHECK ADD CONSTRAINT CK_RouteTestRuns_EvidencePhotoUrlsJson CHECK
    (EvidencePhotoUrlsJson IS NULL OR ISJSON(EvidencePhotoUrlsJson) = 1);
GO

-- v1.28 (ADR-0090): Trạng thái nạp bản đồ tự động của robot; tách bảng riêng như TourOperatorPresence để
-- báo cáo LoadMap không làm đổi Robots.RowVersion gây STALE_VERSION cho web.
CREATE TABLE dbo.RobotMapLoads
(
    RobotId                  UNIQUEIDENTIFIER          NOT NULL, -- FK tới Robots.Id (1:1).
    LoadedMapVersionId       UNIQUEIDENTIFIER          NULL,     -- FK tới MapVersions.Id; bản đồ robot báo đã nạp thành công gần nhất.
    LoadedPackageSha256      BINARY(32)                NULL,     -- SHA-256 gói bản đồ robot đã kiểm và nạp.
    MapLoadedAt              DATETIMEOFFSET(3)         NULL,     -- Thời điểm backend ghi nhận robot nạp bản đồ thành công, UTC.
    LastMapLoadErrorCode     NVARCHAR(100)             NULL,     -- Mã lỗi lần nạp thất bại gần nhất; xóa khi nạp thành công.
    LastMapLoadErrorAt       DATETIMEOFFSET(3)         NULL,     -- Thời điểm lần nạp thất bại gần nhất, UTC.
    UpdatedAt                DATETIMEOFFSET(3)         NOT NULL, -- Thời điểm cập nhật bản ghi gần nhất, UTC.

    CONSTRAINT PK_RobotMapLoads PRIMARY KEY (RobotId),
    CONSTRAINT FK_RobotMapLoads_RobotId FOREIGN KEY (RobotId) REFERENCES dbo.Robots(Id),
    CONSTRAINT FK_RobotMapLoads_LoadedMapVersionId FOREIGN KEY (LoadedMapVersionId) REFERENCES dbo.MapVersions(Id),
    CONSTRAINT CK_RobotMapLoads_Loaded CHECK
        ((LoadedMapVersionId IS NULL AND LoadedPackageSha256 IS NULL AND MapLoadedAt IS NULL)
         OR (LoadedMapVersionId IS NOT NULL AND LoadedPackageSha256 IS NOT NULL AND MapLoadedAt IS NOT NULL)),
    CONSTRAINT CK_RobotMapLoads_Error CHECK
        ((LastMapLoadErrorCode IS NULL AND LastMapLoadErrorAt IS NULL)
         OR (LastMapLoadErrorCode IS NOT NULL AND LastMapLoadErrorAt IS NOT NULL))
);
GO

-- v1.29 (ADR-0092): phiên quét bản đồ từ web. Robot "đang quét" khi có phiên RUNNING/SAVING; hai chỉ mục lọc
-- giữ một phiên đang chạy mỗi robot và mỗi khu vực, nên không cần cột Robots.ActiveMappingSessionId
-- (không đổi Robots.RowVersion, không thêm quyền UPDATE trên Robots).
CREATE TABLE dbo.MappingSessions
(
    Id                       UNIQUEIDENTIFIER          NOT NULL, -- Id phiên quét, gửi trên wire là mappingSessionId.
    RobotId                  UNIQUEIDENTIFIER          NOT NULL, -- FK tới Robots.Id; robot quét.
    AreaKey                  NVARCHAR(100)             NOT NULL, -- FK tới MapAreas.AreaKey; khu vực đích (có thể tạo cùng transaction).
    StartedByUserId          UNIQUEIDENTIFIER          NOT NULL, -- FK tới Users.Id; Technical Staff bấm Bắt đầu quét.
    RequestId                UNIQUEIDENTIFIER          NOT NULL, -- Khóa idempotency của yêu cầu bắt đầu, theo người bắt đầu.
    StartedAt                DATETIMEOFFSET(3)         NOT NULL, -- Lúc tạo phiên, UTC.
    EndedAt                  DATETIMEOFFSET(3)         NULL,     -- Lúc phiên đóng (COMPLETED/CANCELLED/FAILED), UTC.
    State                    VARCHAR(20)               NOT NULL, -- RUNNING | SAVING | COMPLETED | CANCELLED | FAILED.
    EndReason                VARCHAR(100)              NULL,     -- Mã UPPER_SNAKE khi CANCELLED/FAILED (CANCELLED_BY_STAFF, ROBOT_LOST, SAVE_FAILED...).
    EndNote                  NVARCHAR(500)             NULL,     -- Lý do Technical Staff nhập khi Hủy.
    ResultMapVersionId       UNIQUEIDENTIFIER          NULL,     -- FK tới MapVersions.Id; chỉ COMPLETED.
    StartCommandId           UNIQUEIDENTIFIER          NULL,     -- FK tới RobotCommands.Id; lệnh StartMapping của phiên.
    StopCommandId            UNIQUEIDENTIFIER          NULL,     -- FK tới RobotCommands.Id; lệnh StopMapping lưu gói (không phải lệnh hủy discard).
    LastPreviewAt            DATETIMEOFFSET(3)         NULL,     -- Lần gần nhất server nhận khung xem trước (ghi thưa); khung ảnh chỉ ở bộ nhớ.
    FirstPreviewAt           DATETIMEOFFSET(3)         NULL,     -- v1.31: giờ server nhận khung xem trước đầu tiên được chấp nhận; ghi một lần, NULL với phiên cũ hơn v1.31.
    ReassignRobotAfterSave   BIT                       NOT NULL CONSTRAINT DF_MappingSessions_ReassignRobotAfterSave DEFAULT (0), -- v1.36: tự gán lại robot sau khi quét lại bản chưa kiểm.
    ReplacedMapVersionId     UNIQUEIDENTIFIER          NULL,     -- v1.36: FK tới MapVersions.Id; phiên bản chưa kiểm bị gỡ gán lúc bắt đầu quét lại.
    RowVersion               ROWVERSION                NOT NULL, -- Token đồng thời do SQL Server tự đổi khi ghi.

    CONSTRAINT PK_MappingSessions PRIMARY KEY (Id),
    CONSTRAINT FK_MappingSessions_RobotId FOREIGN KEY (RobotId) REFERENCES dbo.Robots(Id),
    CONSTRAINT FK_MappingSessions_AreaKey FOREIGN KEY (AreaKey) REFERENCES dbo.MapAreas(AreaKey),
    CONSTRAINT FK_MappingSessions_StartedByUserId FOREIGN KEY (StartedByUserId) REFERENCES dbo.Users(Id),
    CONSTRAINT FK_MappingSessions_ResultMapVersionId FOREIGN KEY (ResultMapVersionId) REFERENCES dbo.MapVersions(Id),
    CONSTRAINT FK_MappingSessions_ReplacedMapVersionId FOREIGN KEY (ReplacedMapVersionId) REFERENCES dbo.MapVersions(Id),
    CONSTRAINT FK_MappingSessions_StartCommandId FOREIGN KEY (StartCommandId) REFERENCES dbo.RobotCommands(Id),
    CONSTRAINT FK_MappingSessions_StopCommandId FOREIGN KEY (StopCommandId) REFERENCES dbo.RobotCommands(Id),
    CONSTRAINT UQ_MappingSessions_StarterRequest UNIQUE (StartedByUserId, RequestId),
    CONSTRAINT CK_MappingSessions_State CHECK (State IN ('RUNNING','SAVING','COMPLETED','CANCELLED','FAILED')),
    CONSTRAINT CK_MappingSessions_End CHECK
        ((State = 'RUNNING' AND EndedAt IS NULL AND EndReason IS NULL AND ResultMapVersionId IS NULL)
         OR (State = 'SAVING' AND EndedAt IS NULL AND EndReason IS NULL AND ResultMapVersionId IS NULL AND StopCommandId IS NOT NULL)
         OR (State = 'COMPLETED' AND EndedAt IS NOT NULL AND EndReason IS NULL AND ResultMapVersionId IS NOT NULL AND StopCommandId IS NOT NULL)
         OR (State IN ('CANCELLED','FAILED') AND EndedAt IS NOT NULL AND EndReason IS NOT NULL AND ResultMapVersionId IS NULL)),
    CONSTRAINT CK_MappingSessions_EndedAfterStart CHECK (EndedAt IS NULL OR EndedAt >= StartedAt),
    CONSTRAINT CK_MappingSessions_EndReason CHECK (EndReason IS NULL OR (LEN(EndReason) > 0 AND EndReason NOT LIKE '%[^A-Z0-9_]%')),
    CONSTRAINT CK_MappingSessions_FirstPreview CHECK (FirstPreviewAt IS NULL OR LastPreviewAt IS NOT NULL)
);
GO
CREATE UNIQUE INDEX UX_MappingSessions_ActiveRobot ON dbo.MappingSessions(RobotId) WHERE State IN ('RUNNING','SAVING');
GO
CREATE UNIQUE INDEX UX_MappingSessions_ActiveArea ON dbo.MappingSessions(AreaKey) WHERE State IN ('RUNNING','SAVING');
GO
CREATE INDEX IX_MappingSessions_StartedAt ON dbo.MappingSessions(StartedAt DESC, Id);
GO
ALTER TABLE dbo.RobotCommands WITH CHECK ADD CONSTRAINT FK_RobotCommands_MappingSessionId FOREIGN KEY (MappingSessionId) REFERENCES dbo.MappingSessions(Id);
GO

-- v1.32: POI check runs by physical robot (Nav2 GoTo + arrival tolerance + camera confirmation).
CREATE TABLE dbo.PoiCheckRuns
(
    Id                       UNIQUEIDENTIFIER          NOT NULL,
    PoiRevisionId            UNIQUEIDENTIFIER          NOT NULL,
    ProposalId               UNIQUEIDENTIFIER          NOT NULL,
    MapVersionId             UNIQUEIDENTIFIER          NOT NULL,
    PhysicalRobotId          UNIQUEIDENTIFIER          NOT NULL,
    RobotCommandId           UNIQUEIDENTIFIER          NOT NULL,
    StartedByUserId          UNIQUEIDENTIFIER          NOT NULL,
    StartedAt                DATETIMEOFFSET(3)         NOT NULL,
    Status                   VARCHAR(20)               NOT NULL,
    ArrivedX                 FLOAT                     NULL,
    ArrivedY                 FLOAT                     NULL,
    ArrivedYawDeg            FLOAT                     NULL,
    DistanceErrorM           FLOAT                     NULL,
    YawErrorDeg              FLOAT                     NULL,
    FailureCode              NVARCHAR(100)             NULL,
    FailureMessage           NVARCHAR(1000)            NULL,
    CameraConfirmedAt        DATETIMEOFFSET(3)         NULL,
    CameraConfirmedByUserId  UNIQUEIDENTIFIER          NULL,
    CameraNote               NVARCHAR(1000)            NULL,
    Result                   VARCHAR(10)               NULL,
    FinishedAt               DATETIMEOFFSET(3)         NULL,
    PhotoRef                 NVARCHAR(500)             NULL,     -- v1.34 (ADR-0095): URL https (Cloudinary, như ADR-0078) của ảnh chụp tại chỗ khi xác nhận; NULL khi chưa có ảnh.

    CONSTRAINT PK_PoiCheckRuns PRIMARY KEY (Id),
    CONSTRAINT FK_PoiCheckRuns_PoiRevisionId FOREIGN KEY (PoiRevisionId) REFERENCES dbo.PoiProposalRevisions(Id),
    CONSTRAINT FK_PoiCheckRuns_ProposalId FOREIGN KEY (ProposalId) REFERENCES dbo.PoiProposals(Id),
    CONSTRAINT FK_PoiCheckRuns_MapVersionId FOREIGN KEY (MapVersionId) REFERENCES dbo.MapVersions(Id),
    CONSTRAINT FK_PoiCheckRuns_PhysicalRobotId FOREIGN KEY (PhysicalRobotId) REFERENCES dbo.Robots(Id),
    CONSTRAINT FK_PoiCheckRuns_RobotCommandId FOREIGN KEY (RobotCommandId) REFERENCES dbo.RobotCommands(Id),
    CONSTRAINT FK_PoiCheckRuns_StartedByUserId FOREIGN KEY (StartedByUserId) REFERENCES dbo.Users(Id),
    CONSTRAINT FK_PoiCheckRuns_CameraConfirmedByUserId FOREIGN KEY (CameraConfirmedByUserId) REFERENCES dbo.Users(Id),
    CONSTRAINT CK_PoiCheckRuns_Status CHECK (Status IN ('Queued','Running','Arrived','Deviated','Failed','TimedOut','Cancelled')),
    CONSTRAINT CK_PoiCheckRuns_Result CHECK (Result IS NULL OR Result IN ('PASS','FAIL')),
    CONSTRAINT CK_PoiCheckRuns_PhotoRef CHECK (PhotoRef IS NULL OR PhotoRef LIKE N'https://%')
);
GO
CREATE INDEX IX_PoiCheckRuns_PoiRevision_StartedAt ON dbo.PoiCheckRuns(PoiRevisionId, StartedAt DESC);
GO
CREATE UNIQUE INDEX UX_PoiCheckRuns_RobotCommand ON dbo.PoiCheckRuns(RobotCommandId);
GO
CREATE UNIQUE INDEX UX_PoiCheckRuns_OneOpenPerRobot ON dbo.PoiCheckRuns(PhysicalRobotId) WHERE Status IN ('Queued', 'Running');
GO

-- v1.34 (ADR-0098 route test by robot): the PASS record says how it was verified; NULL = old manual record.
ALTER TABLE dbo.RouteTestRuns ADD VerificationMethod VARCHAR(20) NULL; -- ROBOT_RUN khi bản PASS do lượt chạy robot thật ghi; NULL với bản ghi tay cũ.
GO
ALTER TABLE dbo.RouteTestRuns WITH CHECK ADD CONSTRAINT CK_RouteTestRuns_VerificationMethod CHECK
    (VerificationMethod IS NULL OR VerificationMethod = 'ROBOT_RUN');
GO

-- v1.34 (ADR-0098): one real-robot run of a route revision, leg by leg (approach leg 0 from CURRENT, then S -> POIs).
CREATE TABLE dbo.RouteRobotTestRuns
(
    Id                       UNIQUEIDENTIFIER          NOT NULL,
    RouteRevisionId          UNIQUEIDENTIFIER          NOT NULL, -- FK tới RouteRevisions.Id; phiên bản tuyến được chạy thử.
    MapVersionId             UNIQUEIDENTIFIER          NOT NULL, -- FK tới MapVersions.Id; bản đồ của phiên bản tuyến.
    RobotId                  UNIQUEIDENTIFIER          NOT NULL, -- FK tới Robots.Id; robot thật chạy thử.
    StartedByUserId          UNIQUEIDENTIFIER          NOT NULL, -- FK tới Users.Id; TechnicalStaff bấm chạy thử.
    StartedAt                DATETIMEOFFSET(3)         NOT NULL,
    Status                   VARCHAR(20)               NOT NULL, -- Queued | Running | Passed | Failed | Aborted (v1.41) | Cancelled | TimedOut (dữ liệu cũ).
    CurrentLegIndex          INT                       NOT NULL, -- Chặng đang chạy (0 = chặng tiếp cận từ vị trí hiện tại).
    FailureCode              NVARCHAR(100)             NULL,
    FailureMessage           NVARCHAR(1000)            NULL,
    FinishedAt               DATETIMEOFFSET(3)         NULL,
    RouteTestRunId           UNIQUEIDENTIFIER          NULL,     -- FK tới RouteTestRuns.Id; bản PASS được ghi khi lượt chạy Passed.
    AbortReason              NVARCHAR(20)              NULL,     -- v1.41 (ADR-0098): lý do dừng lượt khi lỗi nặng (TIMEOUT | DISCONNECTED | CANCELLED | ESTOP); NULL khi lượt không bị dừng.

    CONSTRAINT PK_RouteRobotTestRuns PRIMARY KEY (Id),
    CONSTRAINT FK_RouteRobotTestRuns_RouteRevisionId FOREIGN KEY (RouteRevisionId) REFERENCES dbo.RouteRevisions(Id),
    CONSTRAINT FK_RouteRobotTestRuns_MapVersionId FOREIGN KEY (MapVersionId) REFERENCES dbo.MapVersions(Id),
    CONSTRAINT FK_RouteRobotTestRuns_RobotId FOREIGN KEY (RobotId) REFERENCES dbo.Robots(Id),
    CONSTRAINT FK_RouteRobotTestRuns_StartedByUserId FOREIGN KEY (StartedByUserId) REFERENCES dbo.Users(Id),
    CONSTRAINT FK_RouteRobotTestRuns_RouteTestRunId FOREIGN KEY (RouteTestRunId) REFERENCES dbo.RouteTestRuns(Id),
    CONSTRAINT CK_RouteRobotTestRuns_Status CHECK (Status IN ('Queued','Running','Passed','Failed','Aborted','Cancelled','TimedOut')),
    CONSTRAINT CK_RouteRobotTestRuns_AbortReason CHECK (AbortReason IS NULL OR AbortReason IN ('TIMEOUT','DISCONNECTED','CANCELLED','ESTOP')),
    CONSTRAINT CK_RouteRobotTestRuns_CurrentLegIndex CHECK (CurrentLegIndex >= 0)
);
GO
CREATE INDEX IX_RouteRobotTestRuns_Revision ON dbo.RouteRobotTestRuns(RouteRevisionId, StartedAt DESC);
GO
CREATE UNIQUE INDEX UX_RouteRobotTestRuns_OpenRobot ON dbo.RouteRobotTestRuns(RobotId) WHERE Status IN ('Queued', 'Running');
GO

-- v1.34 (ADR-0098): the legs of one run. Node: 'S' = route start pose, 'CURRENT' = robot position (FromNode of leg 0 only),
-- otherwise the PoiProposalRevision Id formatted "D" (lowercase guid).
CREATE TABLE dbo.RouteRobotTestLegs
(
    Id                       UNIQUEIDENTIFIER          NOT NULL,
    RunId                    UNIQUEIDENTIFIER          NOT NULL, -- FK tới RouteRobotTestRuns.Id.
    LegIndex                 INT                       NOT NULL, -- 0 = chặng tiếp cận.
    FromNode                 NVARCHAR(64)              NOT NULL,
    ToNode                   NVARCHAR(64)              NOT NULL,
    TargetX                  DECIMAL(10,4)             NOT NULL,
    TargetY                  DECIMAL(10,4)             NOT NULL,
    TargetYaw                DECIMAL(9,6)              NOT NULL,
    RobotCommandId           UNIQUEIDENTIFIER          NULL,     -- FK tới RobotCommands.Id; GoTo của chặng, NULL khi chưa gửi.
    Status                   VARCHAR(20)               NOT NULL, -- Pending | Running | Arrived | Deviated | Failed.
    ArrivedX                 FLOAT                     NULL,
    ArrivedY                 FLOAT                     NULL,
    DistanceErrorM           FLOAT                     NULL,
    StartedAt                DATETIMEOFFSET(3)         NULL,
    FinishedAt               DATETIMEOFFSET(3)         NULL,
    FailureCode              NVARCHAR(100)             NULL,     -- v1.41 (ADR-0098): mã lỗi của chặng (NAV2_ABORTED, DEVIATED, TIMEOUT...); chặng lỗi nhẹ thì lượt vẫn đi tiếp.

    CONSTRAINT PK_RouteRobotTestLegs PRIMARY KEY (Id),
    CONSTRAINT FK_RouteRobotTestLegs_RunId FOREIGN KEY (RunId) REFERENCES dbo.RouteRobotTestRuns(Id),
    CONSTRAINT FK_RouteRobotTestLegs_RobotCommandId FOREIGN KEY (RobotCommandId) REFERENCES dbo.RobotCommands(Id),
    CONSTRAINT UQ_RouteRobotTestLegs_RunLeg UNIQUE (RunId, LegIndex),
    CONSTRAINT CK_RouteRobotTestLegs_LegIndex CHECK (LegIndex >= 0),
    CONSTRAINT CK_RouteRobotTestLegs_Status CHECK (Status IN ('Pending','Running','Arrived','Deviated','Failed'))
);
GO
CREATE UNIQUE INDEX UX_RouteRobotTestLegs_RobotCommand ON dbo.RouteRobotTestLegs(RobotCommandId) WHERE RobotCommandId IS NOT NULL;
GO

-- v1.34 (ADR-0098): one arrival record per real GoTo between two nodes, from a Tour leg or a route robot test leg.
CREATE TABLE dbo.RobotLegEvidence
(
    Id                       UNIQUEIDENTIFIER          NOT NULL,
    MapVersionId             UNIQUEIDENTIFIER          NOT NULL, -- FK tới MapVersions.Id.
    FromNode                 NVARCHAR(64)              NOT NULL,
    ToNode                   NVARCHAR(64)              NOT NULL,
    TourId                   UNIQUEIDENTIFIER          NULL,     -- FK tới Tours.Id; chặng của Tour thật.
    RouteRobotTestRunId      UNIQUEIDENTIFIER          NULL,     -- FK tới RouteRobotTestRuns.Id; chặng của lượt chạy thử.
    RobotCommandId           UNIQUEIDENTIFIER          NOT NULL, -- FK tới RobotCommands.Id; GoTo đã tới, mỗi lệnh một bằng chứng.
    ArrivedAt                DATETIMEOFFSET(3)         NOT NULL,
    DistanceErrorM           FLOAT                     NOT NULL,
    [Within]                 BIT                       NOT NULL, -- 1 khi lệch <= ngưỡng tới nơi lúc ghi.

    CONSTRAINT PK_RobotLegEvidence PRIMARY KEY (Id),
    CONSTRAINT FK_RobotLegEvidence_MapVersionId FOREIGN KEY (MapVersionId) REFERENCES dbo.MapVersions(Id),
    CONSTRAINT FK_RobotLegEvidence_TourId FOREIGN KEY (TourId) REFERENCES dbo.Tours(Id),
    CONSTRAINT FK_RobotLegEvidence_RouteRobotTestRunId FOREIGN KEY (RouteRobotTestRunId) REFERENCES dbo.RouteRobotTestRuns(Id),
    CONSTRAINT FK_RobotLegEvidence_RobotCommandId FOREIGN KEY (RobotCommandId) REFERENCES dbo.RobotCommands(Id),
    CONSTRAINT UQ_RobotLegEvidence_RobotCommand UNIQUE (RobotCommandId),
    CONSTRAINT CK_RobotLegEvidence_Source CHECK
        ((TourId IS NOT NULL AND RouteRobotTestRunId IS NULL) OR (TourId IS NULL AND RouteRobotTestRunId IS NOT NULL))
);
GO
CREATE INDEX IX_RobotLegEvidence_MapLeg ON dbo.RobotLegEvidence(MapVersionId, FromNode, ToNode);
GO

-- v1.37 (ADR-0100): mô hình 3D tải lên cho một phiên bản bản đồ, file .glb trên Cloudinary.
-- Mỗi phiên bản có tối đa một mô hình đang dùng (RemovedAt IS NULL); thay hoặc gỡ chỉ đánh dấu RemovedAt, giữ dòng cũ để đối chiếu.
-- Khớp: plan = Scale·R(Theta)·(x, y) + (X0, Y0), mét bản đồ sang mét mặt bằng mô hình (glTF x, −z).
-- v1.43: Z0 nâng/hạ bản quét theo trục đứng của mô hình (glTF y), mét.
CREATE TABLE dbo.MapVersionModels
(
    Id                       UNIQUEIDENTIFIER          NOT NULL,
    MapVersionId             UNIQUEIDENTIFIER          NOT NULL, -- FK tới MapVersions.Id.
    ModelUrl                 NVARCHAR(500)             NOT NULL, -- URL Cloudinary của file .glb.
    ModelSha256              BINARY(32)                NOT NULL, -- SHA-256 trình duyệt tính trước khi tải.
    SizeBytes                INT                       NOT NULL,
    FitMethod                VARCHAR(20)               NOT NULL, -- IDENTITY | LANDMARKS.
    Theta                    FLOAT                     NOT NULL, -- Góc quay, radian.
    Scale                    FLOAT                     NOT NULL,
    X0                       FLOAT                     NOT NULL,
    Y0                       FLOAT                     NOT NULL,
    LandmarksJson            NVARCHAR(4000)            NULL,     -- Chỉ LANDMARKS: các cặp điểm đã dùng để khớp.
    MedianResidualMeters     FLOAT                     NULL,     -- Chỉ LANDMARKS: sai lệch trung vị sau khớp.
    MaxResidualMeters        FLOAT                     NULL,     -- Chỉ LANDMARKS: sai lệch lớn nhất sau khớp.
    UploadedByUserId         UNIQUEIDENTIFIER          NOT NULL,
    UploadRequestId          UNIQUEIDENTIFIER          NOT NULL,
    UploadedAt               DATETIMEOFFSET(3)         NOT NULL,
    RemovedAt                DATETIMEOFFSET(3)         NULL,     -- Lúc bị thay hoặc gỡ, UTC.
    RemovedByUserId          UNIQUEIDENTIFIER          NULL,
    Z0                       FLOAT                     NOT NULL CONSTRAINT DF_MapVersionModels_Z0 DEFAULT (0), -- v1.43 (ADR-0100 bổ sung): dời bản quét lên/xuống trên mô hình, mét; không đổi phép khớp mặt bằng.

    CONSTRAINT PK_MapVersionModels PRIMARY KEY (Id),
    CONSTRAINT FK_MapVersionModels_MapVersionId FOREIGN KEY (MapVersionId) REFERENCES dbo.MapVersions(Id),
    CONSTRAINT FK_MapVersionModels_UploadedByUserId FOREIGN KEY (UploadedByUserId) REFERENCES dbo.Users(Id),
    CONSTRAINT FK_MapVersionModels_RemovedByUserId FOREIGN KEY (RemovedByUserId) REFERENCES dbo.Users(Id),
    CONSTRAINT UQ_MapVersionModels_UploaderRequest UNIQUE (UploadedByUserId, UploadRequestId),
    CONSTRAINT CK_MapVersionModels_Url CHECK (ModelUrl LIKE N'https://%'),
    CONSTRAINT CK_MapVersionModels_Size CHECK (SizeBytes BETWEEN 1 AND 10485760),
    CONSTRAINT CK_MapVersionModels_Fit CHECK (Scale > 0 AND
        ((FitMethod = 'IDENTITY' AND LandmarksJson IS NULL AND MedianResidualMeters IS NULL AND MaxResidualMeters IS NULL)
         OR (FitMethod = 'LANDMARKS' AND LandmarksJson IS NOT NULL AND ISJSON(LandmarksJson) = 1
             AND MedianResidualMeters >= 0 AND MaxResidualMeters >= MedianResidualMeters))),
    CONSTRAINT CK_MapVersionModels_Removed CHECK
        ((RemovedAt IS NULL AND RemovedByUserId IS NULL) OR (RemovedAt IS NOT NULL AND RemovedByUserId IS NOT NULL))
);
GO
CREATE UNIQUE INDEX UX_MapVersionModels_ActiveVersion ON dbo.MapVersionModels(MapVersionId) WHERE RemovedAt IS NULL;
GO

-- v1.39 (ADR-0102): Technical Staff trả một phiên bản tuyến đã gửi về Staff kèm lý do. Chỉ ghi thêm; phiên bản bị trả
-- giữ làm lịch sử, Staff sửa tuyến bằng một phiên bản mới. Một phiên bản bị trả tối đa một lần.
CREATE TABLE dbo.RouteRevisionReturns
(
    Id                       UNIQUEIDENTIFIER          NOT NULL,
    RouteRevisionId          UNIQUEIDENTIFIER          NOT NULL, -- FK tới RouteRevisions.Id; phiên bản bị trả.
    ReturnedByUserId         UNIQUEIDENTIFIER          NOT NULL, -- FK tới Users.Id; TechnicalStaff trả lại.
    ReturnedAt               DATETIMEOFFSET(3)         NOT NULL, -- Thời điểm trả lại, UTC.
    ReturnReason             NVARCHAR(1000)            NOT NULL, -- Lý do cho Staff, tối thiểu 10 ký tự sau khi bỏ khoảng trắng hai đầu.

    CONSTRAINT PK_RouteRevisionReturns PRIMARY KEY (Id),
    CONSTRAINT FK_RouteRevisionReturns_RouteRevisionId FOREIGN KEY (RouteRevisionId) REFERENCES dbo.RouteRevisions(Id),
    CONSTRAINT FK_RouteRevisionReturns_ReturnedByUserId FOREIGN KEY (ReturnedByUserId) REFERENCES dbo.Users(Id),
    CONSTRAINT UQ_RouteRevisionReturns_Revision UNIQUE (RouteRevisionId),
    CONSTRAINT CK_RouteRevisionReturns_Reason CHECK (LEN(LTRIM(RTRIM(ReturnReason))) >= 10)
);
GO

-- v1.39 (ADR-0102): xóa hẳn một tuyến chưa có Tour nào. Ứng dụng không có quyền DELETE trên các bảng tuyến; chỉ được
-- EXECUTE thủ tục này, thủ tục tự kiểm lại điều kiện rồi xóa trong transaction của người gọi.
CREATE PROCEDURE dbo.DeleteVersionedRoute
    @RouteId UNIQUEIDENTIFIER
AS
BEGIN
    SET NOCOUNT ON;
    SET XACT_ABORT ON;
    IF EXISTS (SELECT 1 FROM dbo.Tours WHERE RouteId = @RouteId OR ActiveRouteId = @RouteId
            OR RouteRevisionId IN (SELECT Id FROM dbo.RouteRevisions WHERE RouteId = @RouteId))
        OR EXISTS (SELECT 1 FROM dbo.TourEvents WHERE RouteId = @RouteId)
        OR EXISTS (SELECT 1 FROM dbo.RouteVariants WHERE BaseRouteId = @RouteId OR VariantRouteId = @RouteId)
        THROW 51392, 'ROUTE_HAS_TOURS: a Tour refers to this route; retire it instead.', 1;

    DECLARE @runs TABLE (Id UNIQUEIDENTIFIER NOT NULL PRIMARY KEY);
    INSERT @runs (Id)
    SELECT r.Id FROM dbo.RouteRobotTestRuns r
    JOIN dbo.RouteRevisions rv ON rv.Id = r.RouteRevisionId
    WHERE rv.RouteId = @RouteId;

    DELETE ev FROM dbo.RobotLegEvidence ev JOIN @runs r ON r.Id = ev.RouteRobotTestRunId;
    DELETE lg FROM dbo.RouteRobotTestLegs lg JOIN @runs r ON r.Id = lg.RunId;
    DELETE rrt FROM dbo.RouteRobotTestRuns rrt JOIN @runs r ON r.Id = rrt.Id;
    DELETE rt FROM dbo.RouteTestRuns rt
        JOIN dbo.RouteRevisions rv ON rv.Id = rt.RouteRevisionId WHERE rv.RouteId = @RouteId;
    DELETE rs FROM dbo.RouteRevisionStops rs
        JOIN dbo.RouteRevisions rv ON rv.Id = rs.RouteRevisionId WHERE rv.RouteId = @RouteId;
    DELETE sb FROM dbo.RouteRevisionSubmissions sb
        JOIN dbo.RouteRevisions rv ON rv.Id = sb.RouteRevisionId WHERE rv.RouteId = @RouteId;
    DELETE rr FROM dbo.RouteRevisionReturns rr
        JOIN dbo.RouteRevisions rv ON rv.Id = rr.RouteRevisionId WHERE rv.RouteId = @RouteId;
    DELETE FROM dbo.RouteRevisions WHERE RouteId = @RouteId;
    DELETE FROM dbo.RouteStops WHERE RouteId = @RouteId;
    DELETE FROM dbo.Routes WHERE Id = @RouteId;
END;
GO

-- v1.39 (ADR-0102): xóa hẳn một POI không nằm trong tuyến nào (kể cả tuyến đã ngừng sử dụng), cùng lịch sử kiểm tra,
-- kết quả kiểm chứng, biên nhận nhập và các bản thuyết minh của nó. Lệnh robot đã gửi giữ nguyên.
CREATE PROCEDURE dbo.DeletePoiProposal
    @ProposalId UNIQUEIDENTIFIER
AS
BEGIN
    SET NOCOUNT ON;
    SET XACT_ABORT ON;
    IF EXISTS (SELECT 1 FROM dbo.RouteRevisionStops rs
            JOIN dbo.PoiProposalRevisions rv ON rv.Id = rs.PoiProposalRevisionId
            WHERE rv.ProposalId = @ProposalId)
        OR EXISTS (SELECT 1 FROM dbo.RouteRevisionStops rs
            JOIN dbo.PoiNarrationRevisions nv ON nv.Id = rs.NarrationRevisionId
            WHERE nv.ProposalId = @ProposalId)
        THROW 51393, 'POI_IN_ROUTE: a route stops at this POI; retire it instead.', 1;

    DELETE FROM dbo.PoiCheckRuns WHERE ProposalId = @ProposalId
        OR PoiRevisionId IN (SELECT Id FROM dbo.PoiProposalRevisions WHERE ProposalId = @ProposalId);
    DELETE FROM dbo.PoiImportReceipts WHERE ProposalId = @ProposalId
        OR ProposalRevisionId IN (SELECT Id FROM dbo.PoiProposalRevisions WHERE ProposalId = @ProposalId);
    DELETE nr FROM dbo.PoiNarrationRequestReceipts nr
        JOIN dbo.PoiNarrationRevisions nv ON nv.Id = nr.NarrationRevisionId WHERE nv.ProposalId = @ProposalId;
    DELETE FROM dbo.PoiNarrationRevisions WHERE ProposalId = @ProposalId;
    DELETE vr FROM dbo.PoiVerificationRecords vr
        JOIN dbo.PoiProposalRevisions rv ON rv.Id = vr.ProposalRevisionId WHERE rv.ProposalId = @ProposalId;
    DELETE sb FROM dbo.PoiProposalSubmissions sb
        JOIN dbo.PoiProposalRevisions rv ON rv.Id = sb.ProposalRevisionId WHERE rv.ProposalId = @ProposalId;
    DELETE FROM dbo.PoiProposalRevisions WHERE ProposalId = @ProposalId;
    DELETE FROM dbo.PoiProposals WHERE Id = @ProposalId;
END;
GO
