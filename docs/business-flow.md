# Business flow notes

Short rules that cross several screens. Scope and status stay in `docs/requirements/`; API detail stays in `docs/architecture.md`.

## Removing a Tour that has not started

Cancelling is the only way. There is no delete and no archived state.

- Staff cancels a SCHEDULED or READY Tour before Start and must give a reason.
- SUBMITTED registrations become cancelled. APPROVED registrations keep their state as history.
- Invitations are revoked, sessions close and the robot reservation is released, all in one transaction.
- After that transaction commits, each representative of a registration that was SUBMITTED or APPROVED gets one email with the Tour name, the Vietnam time, the reason and a contact line. It carries no link or code.
- Email runs after commit, so a failed email never undoes the cancel. The Admin audit log shows `TOUR_CANCEL_NOTICE_SENT` or `TOUR_CANCEL_NOTICE_FAILED`. A failed or interrupted notice is not retried automatically, so Staff contacts that group directly.
- Retrying the same cancel request sends nothing new.
- Representatives keep seeing the Tour as "Đã hủy" with the reason, and cannot register or edit.

## Finding past Tours

The Staff Tour list has three tabs: "Sắp diễn ra" (SCHEDULED or READY, start in the future, the default), "Đang chạy" (RUNNING) and "Đã kết thúc / Đã hủy" (COMPLETED, ENDED or CANCELLED).

A SCHEDULED Tour whose start has passed is in none of the tabs, because nothing moves it on until Start exists. The "Trạng thái" filter beside the tabs still lists it.

## Stopping and reopening a versioned Route

Decision: ADR-0037.

- "Ngừng sử dụng" stops new Tours on the route. Create and the slots picker refuse it with `ROUTE_UNAVAILABLE`, and "Tuyến đã chạy thử đạt" hides it.
- It is always allowed. It cancels no Tour and changes no revision, test run or PASS. Tours already scheduled stay on the route and readable; the confirmation lists them with links.
- "Mở lại" only lifts the stop. Creating a Tour still needs an effective PASS.
- Revisions and history stay viewable while a route is stopped.
- Legacy Routes are unchanged.

## Creating a POI with the form

Decision: ADR-0079 (partially supersedes ADR-0060).

- Staff writes the narration in the create form ("Tạo điểm tham quan", tab "Thuyết minh"); the POI cannot be saved without it (`POI_NARRATION_REQUIRED`).
- The POI and narration draft 1 are saved together. Another Staff than its last editor approves it; until then the POI cannot be used in a route (`POI_NARRATION_NOT_APPROVED`).
- While no version is approved, that draft is the POI's only narration: it is edited, not discarded (`NARRATION_LAST_VERSION`).
- Submitting the POI for verification still does not check narration.

## Importing POIs from pose files

Decision: ADR-0038.

- Technical Staff drive the robot to the spot and record its pose on the MiniPC, which writes a YAML file.
- On "Nhập POI từ file" they pick the exact map version and the robot, drop the files, read the preview and add an evidence note. If any file fails, nothing is imported.
- A `verified: true` file needs that robot's latest deployment check to be a PASS on this map. It is recorded as "Ghi pose trực tiếp trên robot" with the raw file. It claims nothing about reach, stop, localization or camera.
- A `verified: false` file goes to the normal "Kiểm chứng POI" queue.
- The same file on the same map changes nothing. A new file with a known `id` adds a revision of that POI and keeps what Staff wrote.
- Staff sees "Cần bổ sung nội dung thuyết minh" on imported POIs and adds name and narration through a normal edit. Keeping the pose keeps the PASS. Moving it or changing the camera needs a new check.
- A route cannot use a POI without narration approved by a second Staff (`POI_NARRATION_NOT_APPROVED`, ADR-0060), and the whole-route test run is still required.

## Input limits for maps and poses

Decision: ADR-0040.

- A package already uploaded to an area is refused with the version that holds it. Uploading the same package to another area is also refused with 409 `MAP_PACKAGE_DUPLICATE` (naming the active area and version) while an active (`RetiredAt == null`) version holds that SHA-256; retiring that version frees the package for another area, and reopening a retired version refuses with 409 `MAP_PACKAGE_DUPLICATE` if another active version now holds the same package. Retrying the same upload (`requestId`) still returns the original version.
- The camera head action of a POI is one of Phía trước, Bên trái, Bên phải, Không tự xoay, Quét trái rồi phải (10 to 170 degrees each side) or a custom angle (PAN -170 to 170, TILT -18 to 18), `PoiCameraPresets` (ADR-0045 addendum 10/11/2026). A POI revision that still holds an older value keeps it as history, and the next revision must pick a valid one. A new pose file for such a POI waits until Staff has done that.
- A newly written pose needs free floor around it, 0,30 m by default: every cell the circle touches must be inside the map and free, not occupied or unknown. This covers Staff POI edits, pose file preview and import, and route start and end poses. The picker draws the circle and shows the same message before submit, and preview shows it per file.
- Poses already stored stay valid. A content edit that keeps the map and position is not checked again, so its PASS still stands. Moving the pose or changing the map is.

## Setting up a robot and its life cycle

Decision: ADR-0039.

- One physical robot has one robot record. The system cannot attest hardware, so this is an operating rule. Replacing a robot means deactivating the old record and registering the new one.
- Setup order: register the robot, assign a map, then install the MiniPC: its key is issued in that step and typed in at once with the install script, and the MiniPC connects once so the connection is confirmed. Then record a deployment check on that map. The server does not need a key to assign a map; the web puts the map first so a one-time key is never kept between two steps (owner decision 05/12/2026).
- One map area has one robot for now. Assigning an area another robot holds is refused with `MAP_AREA_ALREADY_ASSIGNED`, which names that robot. Clear it first. This limit is to be relaxed when the fleet grows.
- Changing a robot's map replaces the old assignment and frees the old area. The confirmation lists Tours that cannot run on the new map. They are not cancelled, so Staff decides what happens to them.
- A Tour accepts only a usable robot: not deactivated, connection confirmed, and latest deployment check a PASS on the route's exact map. Otherwise `ROBOT_NOT_READY_FOR_ROUTE` gives the reason. Tours already created are not changed.
- "Ngừng sử dụng" needs a reason. In one step it revokes the key, clears the map and lists the Tours reserved on the robot, without cancelling them. The robot leaves every picker and stays on the robot page under "Ngừng sử dụng" with its history.
- "Kích hoạt lại" only lifts the stop. Technical Staff must issue a new key and assign a map again.
