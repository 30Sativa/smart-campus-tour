# SmartCampus Backend Architecture

> Authoritative architecture guide for `backend/SmartCampus.slnx` (.NET 10, ASP.NET Core Web API, MediatR, FluentValidation, EF Core Database-First, SignalR, xUnit).
> For cross-system contracts across `robot/`, `digital-twin/`, `backend/`, `ai-assistant/`, and `web/`, see the repo-root [`docs/architecture.md`](../../docs/architecture.md).

---

## 1. Solution Structure

The backend uses a **four-project Clean Architecture** solution with two test projects—no extra abstraction layers or generic repository frameworks.

```text
backend/
├── SmartCampus.slnx
├── database/                         SQL Server Database-First schema & additive patches
├── docs/
│   ├── ARCHITECTURE.md               This document
│   └── *.md                          Feature & deployment runbooks
├── scripts/
│   ├── verify                        Restore (--locked-mode), build (-warnaserror), run tests
│   └── scaffold-db                   EF Core Database-First scaffold script
├── src/
│   ├── SmartCampus.Domain/
│   │   ├── Entities/                 EF-generated partial POCOs + handwritten *.Behavior.cs partials
│   │   └── Exceptions/               DomainException
│   │
│   ├── SmartCampus.Application/
│   │   ├── Common/
│   │   │   ├── Abstractions/         All ports (interfaces) owned by Application:
│   │   │   │   ├── Assistant/        IAiAssistantClient
│   │   │   │   ├── Authentication/   IAuthRepository, IAuthTokenService, IPasswordHasher, IAccountTransaction*
│   │   │   │   ├── FleetCamera/      ICameraDemandStore
│   │   │   │   ├── FleetHead/        IHeadCommandChannel, ITourHeadModeStore
│   │   │   │   ├── FleetSync/        IFleetTelemetryStore, IFleetRobotAuthenticator, robot lifecycle/credential ports
│   │   │   │   ├── Invitations/      IInvitationCodeService, IInvitationEmailSender, InvitationSettings
│   │   │   │   ├── Messaging/        ICommand<T>, IQuery<T>, ITourChangeNotificationCommand, mutation markers
│   │   │   │   ├── Monitoring/       IInfrastructureMetricsCollector
│   │   │   │   ├── Persistence/      IApplicationDbContext, IDatabaseHealthChecker, IDatabaseErrorClassifier,
│   │   │   │   │                     repositories, read-model readers, transaction interfaces
│   │   │   │   ├── RobotDiagnostics/ IRobotDiagnosticsStore
│   │   │   │   ├── Simulation/       ISimulationPosePublisher, SimulationPose
│   │   │   │   └── Tours/            ITourAutoAdvanceStore, ITourChangeNotifier
│   │   │   ├── Authentication/       ApplicationRoles, AccountPasswordPolicy
│   │   │   ├── Behaviors/            MediatR pipeline (notifications, validation, transactions, UnitOfWork)
│   │   │   ├── Exceptions/           ConflictException, NotFoundException, ForbiddenException, UnauthorizedException, ...
│   │   │   └── Models/               PagedResult<T>, ActorStamp, RowVersionToken, RequestPayloadHash
│   │   ├── Features/                 Feature-first vertical slices (Commands/, Queries/, feature-local models)
│   │   │   ├── Accounts/
│   │   │   ├── AuditLogs/
│   │   │   ├── Auth/
│   │   │   ├── FleetCamera/
│   │   │   ├── FleetHead/
│   │   │   ├── FleetSync/            Includes shared RobotConnectionStatusEvaluator
│   │   │   ├── Infrastructure/       InfrastructureHealthModels, GetInfrastructureHealthQueryHandler
│   │   │   ├── Invitations/
│   │   │   ├── MapPoi/               Includes MapPackage/{RosMapYamlParser,PgmImageParser,MapOccupancyGrid}
│   │   │   ├── Profile/
│   │   │   ├── RegistrationReview/
│   │   │   ├── Registrations/        Shared registration invariants & models
│   │   │   ├── Representative/
│   │   │   ├── RobotCredentials/
│   │   │   ├── RobotDiagnostics/
│   │   │   ├── RosterEmailCorrection/
│   │   │   ├── Routes/
│   │   │   ├── Simulation/
│   │   │   ├── StaffNotifications/
│   │   │   ├── StreamRelay/
│   │   │   ├── StudentQuestions/
│   │   │   ├── StudentTour/
│   │   │   └── Tours/
│   │   └── DependencyInjection.cs    AddApplication()
│   │
│   ├── SmartCampus.Infrastructure/
│   │   ├── Authentication/           Jwt/, PasswordHashing/, Seeding/, UsernameNormalization/, FleetRobotAuthenticator
│   │   ├── Integrations/             External HTTP & in-memory runtime adapters:
│   │   │   ├── Assistant/            HttpAiAssistantClient, AiAssistantConfiguration
│   │   │   ├── FleetCamera/          InMemoryCameraDemandStore
│   │   │   ├── FleetHead/            InMemoryHeadCommandChannel, InMemoryTourHeadModeStore
│   │   │   ├── FleetSync/            InMemoryFleetTelemetryStore, UnavailableOperatorConsolePresence,
│   │   │   │                         FleetRobotCredentialProvisioner
│   │   │   ├── Invitations/          ResendInvitationEmailSender, InvitationCodeService, email templates
│   │   │   ├── RobotDiagnostics/     InMemoryRobotDiagnosticsStore
│   │   │   └── Tours/                InMemoryTourAutoAdvanceStore
│   │   ├── Monitoring/               InfrastructureMetricsCollector + HostSystem/Runtime/Backup readers
│   │   ├── Persistence/
│   │   │   ├── ApplicationDbContext.cs               EF-generated context (do not hand-edit)
│   │   │   ├── ApplicationDbContext.Abstractions.cs  IApplicationDbContext + SQL unique-violation translation
│   │   │   ├── EfDatabaseHealthChecker.cs            IDatabaseHealthChecker implementation
│   │   │   ├── Ef*Transaction.cs                     Feature transaction boundaries
│   │   │   ├── Extensions/           QueryablePaginationExtensions (overflow-safe ToPagedResultAsync)
│   │   │   ├── Internal/             SqlAppLock, EfSqlExceptionTranslator, EfTransactionExecutor
│   │   │   ├── Repositories/         Cohesive EF repositories & readers (including split Map/POI & Robot EF stores)
│   │   │   └── Seeding/              DemoPoiSeeder, DemoPoiFixture
│   │   └── DependencyInjection.cs    AddInfrastructure(configuration) split by subsystem
│   │
│   └── SmartCampus.Api/
│       ├── ApiDocumentation/         Opt-in OpenAPI / Swagger UI & operation metadata
│       ├── BackgroundServices/       Hosted workers (InvitationEmailWorker, FleetCommand*, TourAuto*, RosterExpiry*)
│       │                             & NoticeBatchDispatcher-backed email dispatchers
│       ├── Cli/                      Explicit CLI & local fixture commands (never auto-run on HTTP boot)
│       ├── Common/
│       │   ├── Authentication/       ApiRolePolicies, ClaimsPrincipalExtensions, CookieRequestOrigin,
│       │   │                         FleetRobotAuthentication, StudentSessionCookie
│       │   ├── RateLimiting/         ApiRateLimitPolicies
│       │   ├── Requests/             CollectionQueryParameters, FormFileReader
│       │   └── Responses/            BaseResponse<T>, PagedResponse<T>, PaginationMetadata
│       ├── Composition/              Modular startup wiring (CliStartupRunner, ApiSecurity, ApiRateLimiting,
│       │                             ApiIntegrations, HealthEndpoints)
│       ├── Controllers/              Thin HTTP controllers grouped by cohesive resource/domain:
│       │                             MapVersionsController, PhysicalRobotsController, PoiImportsController,
│       │                             PoiProposalsController, StaffToursController, StaffTourHeadController, ...
│       ├── ExceptionHandling/        GlobalExceptionHandler (persistence-agnostic via IDatabaseErrorClassifier)
│       ├── Hubs/                     SignalR Hubs (FleetOperationsHub, SimulationHub, TourChangeBroadcaster)
│       └── Program.cs                Thin composition root
│
└── tests/
    ├── SmartCampus.UnitTests/        References Domain + Application only (pure unit tests)
    └── SmartCampus.IntegrationTests/ References Api + Application + Domain + Infrastructure (DI, EF, HTTP, opt-in SQL)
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

- **`SmartCampus.Domain`**: Database-First generated partial entity POCOs plus handwritten `*.Behavior.cs` partials (`Tour.Behavior.cs`, `RobotCommand.Behavior.cs`, `Route.Behavior.cs`, `Robot.Behavior.cs`, `PoiProposal.Behavior.cs`, `PoiNarrationRevision.Behavior.cs`, `MapVersion.Behavior.cs`) encapsulating pure entity state predicates and state transitions. No infrastructure or framework dependencies.
- **`SmartCampus.Application`**: Feature-first CQRS commands/queries, FluentValidation validators, MediatR handlers, pipeline behaviors, feature-local DTOs, shared domain-adjacent primitives (`RowVersionToken`, `RequestPayloadHash`, `PagedResult<T>`, `ActorStamp`), and **all** persistence/integration port interfaces under `Common/Abstractions/`.
- **`SmartCampus.Infrastructure`**: EF Core `ApplicationDbContext`, focused per-aggregate repositories and readers under `Persistence/Repositories/`, shared SQL locking (`SqlAppLock`), transaction execution (`EfTransactionExecutor`), SQL error translation (`EfSqlExceptionTranslator` / `IDatabaseErrorClassifier`), database health checking (`EfDatabaseHealthChecker`), authentication technology, external HTTP clients, host/runtime/backup monitoring (`Monitoring/`), and in-memory runtime stores (`Integrations/*`).
- **`SmartCampus.Api`**: Thin composition root (`Program.cs` + `Composition/`), thin resource-focused controllers (`Controllers/`), response envelopes (`BaseResponse`, `PagedResponse`), SignalR Hubs (`Hubs/`), hosted background workers (`BackgroundServices/`), explicit CLI seed/provision commands (`Cli/`), and persistence-agnostic HTTP exception mapping (`GlobalExceptionHandler`).

---

## 3. Architectural Conventions

### 3.1 CQRS & MediatR Pipeline Order

Commands implement `ICommand<T>` (or a transactional subtype such as `ITourMutationCommand<T>`, `IPoiMutationCommand<T>`, `IRouteMutationCommand<T>`, `IRegistrationMutationCommand<T>`, `IAccountTransactionRequest`). Queries implement `IQuery<T>`.

Pipeline behaviors run in strict outermost-to-innermost order (`SmartCampus.Application/DependencyInjection.cs`):

1. `TourChangeNotificationBehavior` — broadcasts `TourUpdated` via `ITourChangeNotifier` **only** after a command implementing `ITourChangeNotificationCommand` succeeds and all inner transactions commit.
2. `ValidationBehavior` — executes registered FluentValidation validators before any transaction or handler runs.
3. Feature Transaction Behaviors (`Account`, `PoiMutation`, `RouteMutation`, `TourMutation`, `Registration`) — open the required SQL isolation level (`ReadCommitted` or `Serializable`) and translate transient SQL deadlocks/conflicts into `ConflictException`.
4. `UnitOfWorkBehavior` — calls `IApplicationDbContext.SaveChangesAsync` once after a successful `ICommand<T>` handler returns. Queries skip this behavior without resolving `IApplicationDbContext`.

### 3.2 Database-First Persistence & Locking Discipline

- SQL scripts under `backend/database/` are the schema source of truth. Never hand-edit generated EF POCOs or `ApplicationDbContext.cs`; place handwritten context extensions in `ApplicationDbContext.Abstractions.cs` and entity behavior in `<Entity>.Behavior.cs`.
- Repositories do **not** call `SaveChangesAsync` in normal command flows (`UnitOfWorkBehavior` owns the single commit), except in self-transacting specialized managers (`EfPhysicalRobotCredentialManager`, `EfRobotLifecycleManager`, `EfRobotMapAssignmentManager`) that own explicit serializable transactions.
- All `sys.sp_getapplock` calls go through `Infrastructure/Persistence/Internal/SqlAppLock.AcquireAsync`.
- All paged EF queries use `QueryablePaginationExtensions.ToPagedResultAsync` (overflow-safe `Skip`/`Take`).
- SQL unique-index violations on `SaveChangesAsync` are translated at the persistence boundary (`ApplicationDbContext.Abstractions.cs` + `EfSqlExceptionTranslator`) into `ConflictException`; `GlobalExceptionHandler` has zero `Microsoft.Data.SqlClient` imports.

### 3.3 Domain Modeling (Pragmatic DDD)

- Use `*.Behavior.cs` partials on entities that carry real state machines or lifecycle invariants (`Tour`, `RobotCommand`, `Robot`, `Route`, `MapVersion`, `PoiProposal`, `PoiNarrationRevision`).
- Keep simple CRUD and read projections simple—no unnecessary Value Object wrappers, aggregate-root base classes, or generic repository layers.
- Query handlers must **never** reach into Command handlers for business rules; shared state rules live on the Domain entity or a feature-level helper (e.g., `Tour.CanSkipStop`, `Tour.CanRetryLeg`, `TourLegDispatch`, `RobotConnectionStatusEvaluator`).

### 3.4 API Controllers & HTTP Conventions

- Controllers are thin transport adapters: bind HTTP input, enforce `[Authorize]` and `[EnableRateLimiting(ApiRateLimitPolicies.*)]`, extract actor identity (`User.GetRequiredUserId()`) or robot proof (`HttpContext.GetRequiredRobotCode()` / `HttpContext.GetRequiredProof()`), dispatch via `ISender`, and wrap results with `BaseResponse.Ok(...)` or `PagedResponse.Ok(...)`.
- Never return Domain/EF entities directly from controllers.
- Keep controllers cohesive by domain resource (e.g., `MapVersionsController`, `PhysicalRobotsController`, `PoiImportsController`, `PoiProposalsController`, `StaffToursController`, `StaffTourHeadController`).
- Keep `ApiOperationDocumentation.cs` synchronized whenever controller or action names change.

---

## 4. Where to Place New Features

| Artifact | Canonical Location |
|---|---|
| New entity state rule / predicate / transition | `src/SmartCampus.Domain/Entities/<Entity>.Behavior.cs` |
| New command (write use case) | `src/SmartCampus.Application/Features/<Feature>/Commands/<UseCase>/` |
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

## 5. Guidelines for Future AI Coding Agents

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
