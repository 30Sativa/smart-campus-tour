---
name: c4-architecture
description: Document software architecture with the C4 model (context, container, component, code). Use for system structure and deployment-level documentation.
---

# C4 Architecture

Follow `diagram-rules` first.

- Pick the level: System Context, Container, Component, or Code. One diagram per level and per question.
- Containers and components come from the repo (`backend`, `web`, `ai-assistant`, `robot`, `digital-twin`, MediaMTX relay, SQL Server) and from `docs/architecture.md` and `docs/decisions/`. Do not invent any.
- Every element has a name, a type and a short technology note; every arrow has a verb and the protocol.
- Mark external systems (Email, Speech recognition, Generative AI, Media storage) as external.
- Draw C4 views as pages of `docs/diagrams/Diagram.drawio` (see `diagram-rules`).
- Cite the ADR that justifies a non-obvious link (for example ADR-0063 for the fallback video path).
