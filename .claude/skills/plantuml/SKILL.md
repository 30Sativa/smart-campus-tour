---
name: plantuml
description: Write PlantUML (.puml) for UML use case, activity, class and sequence diagrams. Use when a UML diagram must be text-based, versioned and re-renderable.
---

# PlantUML

Follow `diagram-rules` first.

- V1 uses draw.io only; use PlantUML only when requested. Sources go next to the diagram request, not in per-type folders (see `diagram-rules`).
- Start with `@startuml` and a `title UML <type> – <name>`; set `skinparam backgroundColor white`, `defaultFontName Helvetica`, `defaultFontSize 12`, and black lines.
- Use cases: actors and use-case ids exactly as in the SRS (`UC-XXX-NN`).
- Activity: swimlanes per actor or system; show every decision with guard labels; fork and join must pair.
- Sequence: participants taken from real code (controllers, services, hubs); message names match real routes and events.
- Class: only classes and members that exist in the code.
- Validate by rendering (`plantuml -tpng`); fix syntax errors, then inspect the image.
