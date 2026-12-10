# Sơ đồ SRS (Report 3 và Report 4)

Nguồn duy nhất: **`Diagram.drawio`** (37 trang, bản sao của file trên Google Drive). PNG trong `png/` do nhóm export từ draw.io theo mục "Export PNG (do nhóm làm)" trong `.claude/skills/diagram-rules/SKILL.md`.

Cột "Report/mục" chỉ ghi Report 3 hoặc Report 4 (số mục chưa điền: nhóm bổ sung khi chốt mục lục Report). Cột caption: R4 lấy từ chú thích dưới hình trong draw.io; R3 chưa có caption trong file nên ghi tiêu đề hình (caption chính thức theo Report 3).

| Figure | Trang draw.io | Report/mục | File PNG | Caption |
|---|---|---|---|---|
| R3-Fig01 | `R3-Fig01-Context` | Report 3 | `png/R3-Fig01-Context.png` | Context diagram – CampusTour DT-AMR platform |
| R3-Fig02 | `R3-Fig02-Activity-Overall` | Report 3 | `png/R3-Fig02-Activity-Overall.png` | Activity diagram – Overall (WF-A to WF-E) |
| R3-Fig03 | `R3-Fig03-Activity-WF-A` | Report 3 | `png/R3-Fig03-Activity-WF-A.png` | Activity diagram – WF-A Prepare and schedule a Tour |
| R3-Fig04 | `R3-Fig04-Activity-WF-B` | Report 3 | `png/R3-Fig04-Activity-WF-B.png` | Activity diagram – WF-B Register a group and issue access codes |
| R3-Fig05 | `R3-Fig05-Activity-WF-C` | Report 3 | `png/R3-Fig05-Activity-WF-C.png` | Activity diagram – WF-C Run a live Tour |
| R3-Fig06 | `R3-Fig06-Activity-WF-D` | Report 3 | `png/R3-Fig06-Activity-WF-D.png` | Activity diagram – WF-D Handle a Tour incident |
| R3-Fig07 | `R3-Fig07-Activity-WF-E` | Report 3 | `png/R3-Fig07-Activity-WF-E.png` | Activity diagram – WF-E Review Tour results and engagement |
| R3-Fig08 | `R3-Fig08-UC-Overview` | Report 3 | `png/R3-Fig08-UC-Overview.png` | Use case diagram – Overview (CampusTour DT-AMR platform) |
| R3-Fig09 | `R3-Fig09-UC-Setup` | Report 3 | `png/R3-Fig09-UC-Setup.png` | Use case diagram – Robot, map, POI, route and content setup |
| R3-Fig10 | `R3-Fig10-UC-Scheduling` | Report 3 | `png/R3-Fig10-UC-Scheduling.png` | Use case diagram – Tour scheduling incl. short-notice |
| R3-Fig11 | `R3-Fig11-UC-Registration` | Report 3 | `png/R3-Fig11-UC-Registration.png` | Use case diagram – Registration and invitations |
| R3-Fig12 | `R3-Fig12-UC-Live-Vote-QA` | Report 3 | `png/R3-Fig12-UC-Live-Vote-QA.png` | Use case diagram – Live viewing, vote and Q&A |
| R3-Fig13 | `R3-Fig13-UC-Operation-Incident` | Report 3 | `png/R3-Fig13-UC-Operation-Incident.png` | Use case diagram – Tour operation and incident |
| R3-Fig14 | `R3-Fig14-UC-Monitoring-Admin` | Report 3 | `png/R3-Fig14-UC-Monitoring-Admin.png` | Use case diagram – Monitoring and administration |
| R3-Fig15 | `R3-Fig15-State-Tour` | Report 3 | `png/R3-Fig15-State-Tour.png` | State machine – Tour |
| R3-Fig16 | `R3-Fig16-State-Robot` | Report 3 | `png/R3-Fig16-State-Robot.png` | State machine – Robot |
| R3-Fig17 | `R3-Fig17-State-AccessCode-Session` | Report 3 | `png/R3-Fig17-State-AccessCode-Session.png` | State machine – Access code and viewer session |
| R3-Fig18 | `R3-Fig18-ScreenFlow` | Report 3 | `png/R3-Fig18-ScreenFlow.png` | Screen flow – CampusTour DT-AMR platform |
| R4-Fig01 | `R4-Fig01-Component` | Report 4 | `png/R4-Fig01-Component.png` | The platform is one ASP.NET Core API with a React SPA, a SQL Server database, a Python Q&A service and a media relay; the AMR and the Quest guide connect only through the fleet sync, the fleet commands poll and the relay. |
| R4-Fig02 | `R4-Fig02-Deployment` | Report 4 | `png/R4-Fig02-Deployment.png` | V1 runs the API, database, relay and Q&A service on one cloud instance, the SPA on a static host, and the ROS 2 stack on the AMR's MiniPC on campus Wi-Fi. |
| R4-Fig03 | `R4-Fig03-ERD-Conceptual` | Report 4 | `png/R4-Fig03-ERD-Conceptual.png` | A Tour runs one tested route on one ready robot for one or more registered groups, whose rows hold the access codes that viewers use to watch, vote and ask. |
| R4-Fig04 | `R4-Fig04-ERD-Logical-Preparation` | Report 4 | `png/R4-Fig04-ERD-Logical-Preparation.png` | Every map, POI, narration and route is versioned and immutable once tested, so a Tour can pin the exact PASS tuple it was scheduled with. |
| R4-Fig05 | `R4-Fig05-ERD-Logical-Tours` | Report 4 | `png/R4-Fig05-ERD-Logical-Tours.png` | Registration rows, access codes, sessions, votes, visits and robot commands all hang off one Tour, and one row can hold only one active code and one vote per stop. |
| R4-Fig06 | `R4-Fig06-Class-TourOperation` | Report 4 | `png/R4-Fig06-Class-TourOperation.png` | Tour state changes and End Early live in the Tour aggregate and its command handlers; start, readiness, voting and the next-stop rule are separate policies and services behind the handlers. |
| R4-Fig07 | `R4-Fig07-Class-PreparationRegistration` | Report 4 | `png/R4-Fig07-Class-PreparationRegistration.png` | Preparation and registration rules are enforced by the versioned entities themselves, so a Tour can only reference verified POIs, approved narration and a tested route. |
| R4-Fig08 | `R4-Fig08-Seq-StartTour` | Report 4 | `png/R4-Fig08-Seq-StartTour.png` | Start succeeds only when the window, readiness and all three dispatch switches hold; otherwise nothing changes and the reason is returned. |
| R4-Fig09 | `R4-Fig09-Seq-VoteNextPoi` | Report 4 | `png/R4-Fig09-Seq-VoteNextPoi.png` | The next POI is decided by one vote per row with a fixed tie-break, and the robot only moves after the ballot is resolved and the leg is queued. |
| R4-Fig10 | `R4-Fig10-Seq-ReissueRevoke` | Report 4 | `png/R4-Fig10-Seq-ReissueRevoke.png` | Revoking or reissuing a code closes the old session on the server, and the viewer page notices within one poll interval and stops playback. |
| R4-Fig11 | `R4-Fig11-Seq-IncidentEndEarly` | Report 4 | `png/R4-Fig11-Seq-IncidentEndEarly.png` | An incident stops the robot locally first; End Early is allowed to the Operator, or to another Staff member only after five minutes of Operator silence, and a robot with an open command stays held for inspection. |
| R4-Fig12 | `R4-Fig12-Seq-PrivateQuestion` | Report 4 | `png/R4-Fig12-Seq-PrivateQuestion.png` | A question never blocks the Tour: it is admitted, answered from the approved content or refused with a fixed reply. |
| R4-Fig13 | `R4-Fig13-Flowchart-ResolveNextPoi` | Report 4 | `png/R4-Fig13-Flowchart-ResolveNextPoi.png` | The next POI is the one with the most votes among unvisited, unlocked POIs; a tie or no vote falls back to the default order. |

Chưa thuộc bảng: 5 trang phần cứng (Block Diagram, Sơ đồ điện x2, Sơ đồ khối, Sơ đồ phân phối nguồn) và `R2-Fig01-Gantt` nằm trong `Diagram.drawio` nhưng không thuộc Report 3/4.
