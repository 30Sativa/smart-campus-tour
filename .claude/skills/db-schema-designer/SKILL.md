---
name: db-schema-designer
description: Model the database and draw ERDs from the real schema. Use for ERD, table design and relationship documentation.
---

# Database Schema Designer

Follow `diagram-rules` first.

- Read the truth first: EF Core entities and migrations under `backend/`, plus the SQL Server schema. Never add tables, columns or relationships that are not there; mark proposed changes as assumptions.
- Show for each table: primary key, foreign keys, key columns and types, nullability, unique constraints.
- Draw relationships with correct cardinality (1:1, 1:N, N:M through a join table).
- Draw ERDs as pages of `docs/diagrams/Diagram.drawio`; table and column names come from the schema on `main` (see `diagram-rules`).
- Logical ERD titles use `UML …` as in the SRS figures.
- Check the result against the migrations: every table and FK in the diagram must exist, and none may be missing.
