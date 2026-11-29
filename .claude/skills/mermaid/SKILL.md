---
name: mermaid
description: Write Mermaid diagrams inside Markdown or .mmd files for technical documentation. Use for lightweight diagrams that render in GitHub and docs.
---

# Mermaid

Follow `diagram-rules` first.

- Embed in Markdown as a fenced `mermaid` block only when requested; V1 diagrams are draw.io (see `diagram-rules`).
- Pick the right type: `flowchart`, `sequenceDiagram`, `classDiagram`, `erDiagram`, `stateDiagram-v2`.
- Keep labels short; quote labels that contain punctuation.
- Names come from the code and the SRS; do not add nodes the project does not have.
- Validate with `mmdc` (mermaid-cli) and inspect the rendered image for overlaps.
- Prefer `drawio` or `plantuml` when the diagram is a formal SRS figure.
