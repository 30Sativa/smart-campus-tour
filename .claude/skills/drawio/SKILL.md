---
name: drawio
description: Create or edit draw.io (diagrams.net) diagrams as editable .drawio files. Use when the diagram must stay editable and professional (SRS figures, UML, architecture).
---

# Draw.io

Follow `diagram-rules` first.

- Source of truth is `docs/diagrams/Diagram.drawio` (copy of the Drive file). Edit only on draw.io web, save, and report the page names. Do not export PNG; the team does (see `diagram-rules`).
- Use real `source`/`target` on edges so connectors follow the shapes; use orthogonal edges with explicit waypoints when a line would cross a box.
- Style: Helvetica 12+, black strokes, white fill, notes `#FFFFE0` only.
- Use stable ids and keep one diagram per page, named like the figure (for example `R3-Fig06-Activity-WF-D`).
- When editing an existing file, change only the pages asked for and compare the other pages afterwards.
- Render and inspect before delivering: no overlapping labels, no crossed connectors, nothing clipped.
