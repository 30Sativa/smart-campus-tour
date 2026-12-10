---
name: diagram-rules
description: Rules for every diagram and business-analysis artifact in this repo. Use before generating, editing or exporting any diagram (ERD, use case, activity, sequence, class, BPMN, architecture).
---

# Diagram and Business Analysis Rules

When generating diagrams, always use the matching skill below.

| Need | Skill |
|---|---|
| Editable professional diagrams | `drawio` |
| UML: use case, activity, class, sequence | `plantuml` |
| Technical docs and Markdown | `mermaid` |
| Database modeling / ERD | `db-schema-designer` |
| Software architecture documentation | `c4-architecture` |
| Conceptual diagrams, visual explanations | `excalidraw` |

## Before generating any diagram

1. Analyze the actual source code, database schema and business requirements.
2. Identify entities, actors, relationships, dependencies and business rules.
3. Follow the standard notation of the selected diagram type.
4. Never invent entities, attributes or relationships the project does not support.
5. Clearly separate assumptions from verified information.
6. Validate diagram syntax and semantic correctness.
7. Render and inspect the result for overlapping elements, crossed connectors and unreadable labels.
8. Edit the editable source only. The agent does not export PNG; the team does (see "Export PNG (do nhóm làm)").

## Where files go

V1 chỉ dùng draw.io; PlantUML/Mermaid/Excalidraw chỉ khi được yêu cầu.

```
docs/diagrams/
  Diagram.drawio   # nguồn duy nhất, 1 trang = 1 hình
  png/             # PNG do nhóm export
  README.md        # bảng Figure | trang draw.io | Report/mục | PNG | caption
```

Do not create per-type folders (ERD, Use Case, ...).

## Quy trình của nhóm

- Nguồn duy nhất là `Diagram.drawio` trên Google Drive (file id `1MxcXayOuUjrIi5ZxntnJB8di5httAiL7`); không giữ bản sửa song song ở nơi khác.
- Agent chỉ sửa trực tiếp trên draw.io web, lưu, rồi báo tên trang đã sửa. Agent không export PNG và không upload hay dọn thư mục R3-/R4-figures-png.
- Khi chốt hình: (a) sửa và lưu trên draw.io web; (b) nhóm export PNG; (c) cập nhật `docs/diagrams` trong repo (Diagram.drawio, png/, README) trong cùng một PR.
- Tên lifeline, class, bảng, endpoint phải lấy từ code trên `main` hoặc từ bảng tương ứng trong Report 3/4. Không đặt tên tạm.

## Export PNG (do nhóm làm)

- Zoom 200% hoặc width ≥ 2000 px, border 10, nền trắng, không transparent.
- Xuất từng trang một.
- Tên file `R3-FigNN-<tên>.png` hoặc `R4-FigNN-<tên>.png` (đúng tên trang draw.io, không hậu tố phiên bản).
- Lưu vào `docs/diagrams/png/` và chèn vào Google Doc.

## Project conventions (SRS figures)

- Titles: `UML <type> – <name>` (existing "Activity diagram – …" titles stay as they are).
- Font Helvetica 12 or larger (never below 11), white background, black lines; the only fill colour is the note yellow `#FFFFE0`.
- PNG at least 2000 px wide.
- No overlapping labels and no connector running through a box.
- Never change Report content to fit a diagram; report the mismatch instead.
