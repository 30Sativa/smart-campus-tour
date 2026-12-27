# SmartCampus Backend Architecture

> Authoritative architecture guide for `backend/SmartCampus.slnx` (.NET 10, ASP.NET Core Web API, MediatR, FluentValidation, EF Core Database-First, SignalR, xUnit).
> For cross-system contracts across `robot/`, `digital-twin/`, `backend/`, `ai-assistant/`, and `web/`, see the repo-root [`docs/architecture.md`](../../docs/architecture.md).

---

## 1. Solution Structure

The backend uses a **four-project Clean Architecture** solution with two test projects—no extra abstraction layers or
generic repository frameworks. The tree names folders, not files: a file is found by its type name (§3.5).

```text
backend/
├── SmartCampus.slnx
├── database/                         SQL Server Database-First schema snapshots & additive patches
├── docs/                             This document, feature documents and deployment runbooks
├── scripts/                          verify, scaffold-db, CI and deployment checks
├── src/
│   ├── SmartCampus.Domain/
│   │   ├── Entities/                 EF-generated POCOs, handwritten *.Behavior.cs partials, domain constants
│   │   └── Exceptions/
│   ├── SmartCampus.Application/
│   │   ├── Common/
│   │   │   ├── Abstractions/<Area>/  Every port: Persistence/ (repositories, readers, transactions), Messaging/ (command
│   │   │   │                         and query markers), Notifications/, FleetSync/, Mapping/, MapPoi/, Speech/, ...
│   │   │   ├── Authentication/       Roles, account password policy
│   │   │   ├── Behaviors/            MediatR pipeline (§3.1)
│   │   │   ├── Exceptions/           Application exceptions the Api maps to HTTP
│   │   │   └── Models/               PagedResult<T>, RowVersionToken, RequestPayloadHash, ActorStamp
│   │   └── Features/<Feature>/
│   │       ├── Commands/<UseCase>/   Command, validator, handler, request/result of that use case
│   │       ├── Queries/<UseCase>/    Query, handler, response of that use case
│   │       ├── Models/               DTOs several use cases of the feature share
│   │       └── <Topic>/              Rules several use cases share, by topic: Tours/{Scheduling,Preparation,Execution,
│   │                                 Voting,Narration,VideoMode,Cancellation}/, FleetCommands/Flows/,
│   │                                 MapPoi/{PoiCheckRuns,PoiImport,MapPackage}/
│   ├── SmartCampus.Infrastructure/
│   │   ├── Authentication/           JWT, password hashing, username normalization, robot credentials, admin seeding
│   │   ├── Integrations/<Area>/      External HTTP clients and in-memory runtime stores
│   │   ├── Monitoring/               Host, runtime and backup readers
│   │   └── Persistence/              ApplicationDbContext, Ef*Transaction, Internal/ (locks, error translation),
│   │                                 Repositories/, Extensions/, Seeding/
│   └── SmartCampus.Api/
│       ├── Controllers/ + Contracts/ Thin controllers and their wire DTOs
│       ├── Hubs/, BackgroundServices/, Cli/, Composition/, ExceptionHandling/, ApiDocumentation/, Common/
│       └── Program.cs                Composition root
└── tests/
    ├── SmartCampus.UnitTests/        Domain + Application, no database; shared doubles in Support/
    └── SmartCampus.IntegrationTests/ DI, EF, HTTP, opt-in SQL; Architecture/ holds the rules of §3.5
```

---

## 2. Project Responsibilities & Dependency Direction

```text
                ┌─────────────────────┐
                │   SmartCampus.Api   │  Composition Root, HTTP, SignalR, Workers, CLI
                └──────────┬──────────┘
                           │ references
              ┌────────────┴────────────┐
              ▼                         ▼
┌──────────────────────────┐  ┌──────────────────────────────┐
│ SmartCampus.Application  │◄─┤  SmartCampus.Infrastructure  │  EF Core, SQL, HTTP Clients,
│ Use Cases, Ports, CQRS   │  │  In-Memory Stores, Monitoring│  Crypto, Auth Tech
└────────────┬─────────────┘  └──────────────┬───────────────┘
             │                               │
             └──────────────┬────────────────┘
                            ▼
                ┌─────────────────────┐
                │ SmartCampus.Domain  │  Entities, Entity Behavior Partials, DomainException
                └─────────────────────┘
```

Verified project references:

| Project | Project References | Forbidden Dependencies |
|---|---|---|
| `SmartCampus.Domain` | *(none)* | EF Core, ASP.NET Core, MediatR, FluentValidation, Infrastructure |
| `SmartCampus.Application` | `SmartCampus.Domain` | EF Core, `DbSet<T>`, `IQueryable<T>`, ASP.NET Core, SignalR, `SqlClient` |
| `SmartCampus.Infrastructure` | `SmartCampus.Application`, `SmartCampus.Domain` | `SmartCampus.Api`, SignalR Hubs |
| `SmartCampus.Api` | `SmartCampus.Application`, `SmartCampus.Infrastructure` | Direct `ApplicationDbContext` or `SqlClient` in HTTP runtime controllers/exception handling/health checks |

### Responsibility Summary

- **`SmartCampus.Domain`**: Database-First generated partial entity POCOs plus handwritten `*.Behavior.cs` partials encapsulating pure entity state predicates and state transitions. No infrastructure or framework dependencies.
- **`SmartCampus.Application`**: Feature-first CQRS commands/queries, FluentValidation validators, MediatR handlers, pipeline behaviors, feature-local DTOs, shared domain-adjacent primitives (`RowVersionToken`, `RequestPayloadHash`, `PagedResult<T>`, `ActorStamp`), and **all** persistence/integration port interfaces under `Common/Abstractions/`.
- **`SmartCampus.Infrastructure`**: EF Core `ApplicationDbContext`, focused per-aggregate repositories and readers under `Persistence/Repositories/`, shared SQL locking (`SqlAppLock`), transaction execution (`EfTransactionExecutor`), SQL error translation (`EfSqlExceptionTranslator` / `IDatabaseErrorClassifier`), database health checking (`EfDatabaseHealthChecker`), authentication technology, external HTTP clients, host/runtime/backup monitoring (`Monitoring/`), and in-memory runtime stores (`Integrations/*`).
- **`SmartCampus.Api`**: Thin composition root (`Program.cs` + `Composition/`), thin resource-focused controllers (`Controllers/`), response envelopes (`BaseResponse`, `PagedResponse`), SignalR Hubs (`Hubs/`), hosted background workers (`BackgroundServices/`), explicit CLI seed/provision commands (`Cli/`), and persistence-agnostic HTTP exception mapping (`GlobalExceptionHandler`).

---

## 3. Architectural Conventions

### 3.1 CQRS & MediatR Pipeline Order

Commands implement `ICommand<T>` (or a transactional subtype such as `ITourMutationCommand<T>`, `IPoiMutationCommand<T>`, `IRouteMutationCommand<T>`, `IRegistrationMutationCommand<T>`, `IAccountTransactionRequest`). Queries implement `IQuery<T>`.

Pipeline behaviors run in strict outermost-to-innermost order (`SmartCampus.Application/DependencyInjection.cs`):

1. Notification behaviors (`TourBallot`, `TourChange`, `StaffNotice`, `PoiQueue`, `RouteQueue`, `Mapping`) — announce a change to the hubs **only** after the command succeeded and every inner transaction committed.
2. `ValidationBehavior` — executes registered FluentValidation validators before any transaction or handler runs.
3. Feature Transaction Behaviors (`Account`, `PoiMutation`, `RouteMutation`, `TourMutation`, `Registration`) — open the required SQL isolation level (`ReadCommitted` or `Serializable`) and translate transient SQL deadlocks/conflicts into `ConflictException`.
4. `UnitOfWorkBehavior` — calls `IApplicationDbContext.SaveChangesAsync` once after a successful `ICommand<T>` handler returns. Queries skip this behavior without resolving `IApplicationDbContext`.

### 3.2 Database-First Persistence & Locking Discipline

- SQL scripts under `backend/database/` are the schema source of truth. Never hand-edit generated EF POCOs or `ApplicationDbContext.cs`; place handwritten context extensions in `ApplicationDbContext.Abstractions.cs` and entity behavior in `<Entity>.Behavior.cs`.
- Repositories do **not** call `SaveChangesAsync` in normal command flows (`UnitOfWorkBehavior` owns the single commit), except in self-transacting specialized managers (`EfPhysicalRobotCredentialManager`, `EfRobotLifecycleManager`, `EfRobotMapAssignmentManager`) that own explicit serializable transactions.
- `sys.sp_getapplock` goes through `Infrastructure/Persistence/Internal/SqlAppLock.AcquireAsync`.
- All paged EF queries use `QueryablePaginationExtensions.ToPagedResultAsync` (overflow-safe `Skip`/`Take`).
- SQL unique-index violations on `SaveChangesAsync` are translated at the persistence boundary (`ApplicationDbContext.Abstractions.cs` + `EfSqlExceptionTranslator`) into `ConflictException`; `GlobalExceptionHandler` has zero `Microsoft.Data.SqlClient` imports.

### 3.3 Domain Modeling (Pragmatic DDD)

- Use `*.Behavior.cs` partials on entities that carry real state machines or lifecycle invariants (for example `Tour`, `RobotCommand`, `Robot`, `PoiCheckRun`). When two use cases make the same change to an entity, that change is a method of the entity (`Robot.ChangeMap`, `PoiCheckRun.Arrive`).
- Keep simple CRUD and read projections simple—no unnecessary Value Object wrappers, aggregate-root base classes, or generic repository layers.
- Query handlers must **never** reach into Command handlers for business rules; shared state rules live on the Domain entity or a feature-level helper (e.g., `Tour.CanSkipStop`, `Tour.CanRetryLeg`, `TourLegDispatch`, `RobotConnectionStatusEvaluator`).

### 3.4 API Controllers & HTTP Conventions

- Controllers are thin transport adapters: bind HTTP input, enforce `[Authorize]` and `[EnableRateLimiting(ApiRateLimitPolicies.*)]`, extract actor identity (`User.GetRequiredUserId()`) or robot proof (`HttpContext.GetRequiredRobotCode()` / `HttpContext.GetRequiredProof()`), dispatch via `ISender`, and wrap results with `BaseResponse.Ok(...)` or `PagedResponse.Ok(...)`.
- Never return Domain/EF entities directly from controllers.
- Keep controllers cohesive by domain resource (`MapVersionsController`, `PhysicalRobotsController`, `PoiImportsController`, `PoiProposalsController`, `StaffToursController`, `StaffTourHeadController`) and keep controller-scoped HTTP wire request/response DTOs in `SmartCampus.Api/Controllers/Contracts/<TypeName>.cs` rather than appending them to `*Controller.cs`.
- Keep `ApiOperationDocumentation.cs` synchronized whenever controller or action names change.

### 3.5 Rules the Build Enforces

The first version of these rules was only written here, and features added later broke most of them: 67 files held several
types, 564 namespaces did not match their folder. They are now tests in
`tests/SmartCampus.IntegrationTests/Architecture/` that need no database and run with every `scripts/verify`.

| Rule | Test | Why |
|---|---|---|
| One top-level type per file, named after it. A generic and its non-generic form share a file; so do the two transaction/scope pairs listed in the test. | `EveryFile_HoldsTheOneTypeItIsNamedAfter` | A type is found by its name, and two people do not edit one file for two reasons. |
| The namespace is the folder path, file-scoped. | `Namespace_IsTheFolderPath`, `EveryFile_DeclaresATypeInAFileScopedNamespace` | A `using` tells which folder a dependency is in. |
| Projects reference inward. Domain needs only the runtime; Application knows no EF Core, SQL or ASP.NET Core. | `Projects_ReferenceInwardOnly`, `Domain_DependsOnTheRuntimeOnly`, `Application_DoesNotKnowPersistenceOrHttp` | Business rules run and are tested without a database or a web server. |
| In Api only `Program.cs`, `Composition/` and `Cli/` name an Infrastructure type; controllers take no repository. | `Api_UsesInfrastructureOnlyToCompose`, `Controllers_DoNotTouchPersistence` | A write cannot skip validation, its transaction or the single save. |
| One handler serves one request; every request has one handler. | `Handlers_ServeOneRequest_AndEveryRequestHasOneHandler` | A handler has one reason to change and only the dependencies of its use case. |
| No constructor makes a service optional (`IFoo? foo = null`). | `Constructors_DoNotMakeADependencyOptional` | The container passes null for a forgotten registration, so the feature stops without an error. Use a `No…` class where nothing should happen. |

Private nested types inside their owner are fine. What a test cannot judge — a class with too many responsibilities, a rule
copied into a second handler, an interface nobody needs — is for review (`backend/AGENTS.md` section 2).

### 3.6 Robot Commands: One Protocol, One Flow per Family

A robot polls for a command, reports phases (accepted, rejected, terminal), and a worker closes what it never answered.
Every command shares that protocol; what a command means does not. So:

- `PollRobotCommand`, `ReportCommandResult` and `SweepRobotCommand` hold only the shared steps and ask
  `FleetCommands/Flows/RobotCommandFlows` for the flow of a command. That class is the only router, and it owns the order
  in which a poll asks: configuration commands (mapping, map load, Nav2) before the telemetry check, because a robot
  without a valid map must still receive them; movement commands (POI check, route test, Tour) after it.
- A flow owns the root lock, the guards and the consequence of one family: `MappingCommandFlow`, `LoadMapCommandFlow`,
  `NavCommandFlow`, `TourCommandFlow`, and `RunCommandFlow<TRun>` for a drive that belongs to a run. POI check and route
  test differ only in what a run does next, which is their `IRobotRunProgress`.
- `RobotCommandResults` holds the acknowledgement rules (duplicate, wrong phase, unknown command) once.
- Queries of the commands in progress are in `IRobotCommandRepository`; a caller locks the root of the command first. A
  command is locked before its run, also by a Staff cancel: the other order deadlocked with a robot's report
  (`RunCancelLockOrder` in the SQL tests).

To add a family: a flow, its place in `RobotCommandFlows`, and tests of poll, result and sweep with `FleetCommandHarness`.

### 3.7 Known Debt

Recorded so that nobody takes it for the intended design:

- **Features depend on each other in cycles** (Tours, Routes, MapPoi, FleetCommands and Mapping; also Tours and
  Registrations, Tours and StudentTour). They are one bounded
  context in practice. Do not add a cycle between two other features; move a shared rule to the feature that owns it.
- **Wide repository interfaces**: `ITourManagementRepository`, `IRouteRevisionRepository`, `IMapVersionRepository` serve many use
  cases each. Splitting them now would lengthen most constructors, because their consumers need several parts. Put a query
  that only one read model needs in its own reader (`IStudentTourViewReader` is the pattern) instead of adding to them.
- **Queueing LoadMap** exists twice (`EfRobotMapAssignmentManager`, `EfMapVersionRepository`) with different answers to an open
  command: refuse, or queue later.
- `RefreshTourNarration` calls two Route handlers directly, to keep one transaction, and so repeats their validation step.
- `GetTour` is a query that writes the Operator's presence.

---

## 4. Where to Place New Features

| Artifact | Canonical Location |
|---|---|
| New entity state rule / predicate / transition | `src/SmartCampus.Domain/Entities/<Entity>.Behavior.cs` |
| New command (write use case) | `src/SmartCampus.Application/Features/<Feature>/Commands/<UseCase>/` |
| New kind of robot command | `src/SmartCampus.Application/Features/FleetCommands/Flows/` (§3.6) |
| New query (read use case) | `src/SmartCampus.Application/Features/<Feature>/Queries/<UseCase>/` |
| New persistence or external-service interface (port) | `src/SmartCampus.Application/Common/Abstractions/<Area>/I<Name>.cs` |
| New EF Core repository / read-model reader | `src/SmartCampus.Infrastructure/Persistence/Repositories/Ef<Name>.cs` |
| New external HTTP client or in-memory runtime store | `src/SmartCampus.Infrastructure/Integrations/<Area>/` |
| New host/runtime/ops monitoring collector | `src/SmartCampus.Infrastructure/Monitoring/` |
| New HTTP endpoints | `src/SmartCampus.Api/Controllers/<Resource>Controller.cs` |
| New SignalR Hub / realtime broadcaster | `src/SmartCampus.Api/Hubs/` |
| New background worker / periodic job | `src/SmartCampus.Api/BackgroundServices/` |
| New CLI / seed / local-fixture utility | `src/SmartCampus.Api/Cli/` |
| New DI / middleware startup registration | `src/SmartCampus.Api/Composition/` (Api) or `DependencyInjection.cs` (Application / Infrastructure) |
| Pure unit tests (Domain, validators, handlers, behaviors) | `tests/SmartCampus.UnitTests/` |
| DI, EF mapping, HTTP, authorization, opt-in SQL tests | `tests/SmartCampus.IntegrationTests/` |

---

## 5. Guidelines for Coding Agents

1. **Respect the four-project boundary**: never add new projects, generic repositories (`IRepository<T>`), AutoMapper, or reflection query engines.
2. **Keep ports in `Application/Common/Abstractions/`**: never define infrastructure interfaces inside `Features/*`, and never place stateful in-memory implementations of Infrastructure ports inside `Application`.
3. **Never leak Infrastructure into Api HTTP code**: controllers, `GlobalExceptionHandler`, and health endpoints must not import `Microsoft.Data.SqlClient` or inject `ApplicationDbContext` directly; use `IDatabaseHealthChecker` and `IDatabaseErrorClassifier`.
4. **Reuse shared cross-cutting primitives**:
   - Optimistic concurrency tokens: `SmartCampus.Application.Common.Models.RowVersionToken`
   - Idempotency payload hashing: `SmartCampus.Application.Common.Models.RequestPayloadHash`
   - SQL application locks: `SmartCampus.Infrastructure.Persistence.Internal.SqlAppLock`
   - SQL transaction & concurrency error mapping: `EfTransactionExecutor` + `EfSqlExceptionTranslator`
   - Paged EF queries: `QueryablePaginationExtensions.ToPagedResultAsync`
   - Api auth/rate-limit/response helpers: `ApiRolePolicies`, `ApiRateLimitPolicies`, `FleetRobotAuthentication.GetRequiredRobotCode()`, `BaseResponse.Ok`, `PagedResponse.Ok`, `FormFileReader`.
5. **Preserve Database-First discipline**: schema changes require an ADR under `docs/decisions/`, SQL schema/patch update, and `backend/scripts/scaffold-db`.
6. **Verify before reporting done**: run `bash backend/scripts/verify` (or `dotnet restore backend/SmartCampus.slnx --locked-mode && dotnet build backend/SmartCampus.slnx -warnaserror --no-restore && dotnet test backend/SmartCampus.slnx --no-build`). Zero warnings and zero failing tests are mandatory.

---

## 6. Documentation Authority & Known Drift

When reconciling repository documents against the current codebase, treat the authoritative source by layer:

- **Business scope baseline**: Report 3 SRS v0.2 adopted via [`docs/decisions/0020-srs-v02-business-baseline-and-technical-staff.md`](../../docs/decisions/0020-srs-v02-business-baseline-and-technical-staff.md) and tracked in [`docs/requirements/srs-v02-backend-gap-register.md`](../../docs/requirements/srs-v02-backend-gap-register.md).
- **Implemented SQL schema**: the newest `backend/database/smart-campus-tour-schema-v*.sql`, the version named by `ARG VERSION` in `backend/Dockerfile.db-init`. This document names no version on purpose.
- **Implemented cross-system & backend runtime**: source code plus accepted ADRs under `docs/decisions/` (including ADR-0042/0043/0049/0090 for Fleet Commands v1, Tour execution, and `LoadMap`).

Known stale documentation references outside `backend/` (left for their owners):

1. **`docs/architecture.md` (§5)** cites an older empty-database snapshot than `backend/Dockerfile.db-init`.
2. **`docs/requirements/srs-v02-backend-gap-register.md`** was last refreshed `2026-11-11`.

Items explicitly marked **PENDING** or requiring approval—such as F-14, branch cutoff, project YAML/frame mapping, global 8/20 Q&A queue, and physical safety acceptance evidence—are **not implemented** and must not be added without explicit authorization.
