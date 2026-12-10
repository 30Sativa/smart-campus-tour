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
│   │   ├── Entities/                 EF-generated partial POCOs, handwritten *.Behavior.cs partials,
│   │   │                             and focused domain constant/value files (RobotCommandKinds,
│   │   │                             RobotCommandPurposes, RobotCommandStates, RobotLegKinds,
│   │   │                             RouteHeadStep, TourRuntime)
│   │   └── Exceptions/               DomainException
│   │
│   ├── SmartCampus.Application/
│   │   ├── Common/
│   │   │   ├── Abstractions/         All ports (interfaces) owned by Application (one type per file):
│   │   │   │   ├── Assistant/        IAiAssistantClient + assistant turn/question/answer records
│   │   │   │   ├── Authentication/   IAuthRepository, IAuthTokenService, IPasswordHasher, IAccountTransaction*
│   │   │   │   ├── FleetCamera/      ICameraDemandStore
│   │   │   │   ├── FleetHead/        IHeadCommandChannel, ITourHeadModeStore
│   │   │   │   ├── FleetSync/        IFleetTelemetryStore, IFleetRobotAuthenticator, robot lifecycle/credential ports
│   │   │   │   ├── Invitations/      IInvitationCodeService, IInvitationEmailSender, InvitationSettings, email models
│   │   │   │   ├── Messaging/        ICommand<T>, IQuery<T>, ITourChangeNotificationCommand,
│   │   │   │   │                     IPoiQueueCommand, IRouteQueueCommand, IStaffNoticeCommand, mutation markers
│   │   │   │   ├── Monitoring/       IInfrastructureMetricsCollector
│   │   │   │   ├── Notifications/    IPoiQueueNotifier, IRouteQueueNotifier, IStaffNoticeNotifier,
│   │   │   │   │                     ITourBallotNotifier, No* defaults, TourBallotSignal, TourBallotSignalQueue
│   │   │   │   ├── Persistence/      IApplicationDbContext, IDatabaseHealthChecker, IDatabaseErrorClassifier,
│   │   │   │   │                     repositories, read-model readers, transaction interfaces
│   │   │   │   ├── RobotDiagnostics/ IRobotDiagnosticsStore
│   │   │   │   ├── Simulation/       ISimulationPosePublisher, SimulationPose
│   │   │   │   ├── Speech/           INarrationSpeech
│   │   │   │   ├── Tours/            ITourAutoAdvanceStore, ITourChangeNotifier, NoTourChangeNotifier
│   │   │   │   └── TourTalk/         ITourTalkStore, TourTalkEntry
│   │   │   ├── Authentication/       ApplicationRoles, AccountPasswordPolicy
│   │   │   ├── Behaviors/            MediatR pipeline (notifications, validation, transactions, UnitOfWork)
│   │   │   ├── Exceptions/           ConflictException, ConflictBlocker, ConflictCheck, NotFoundException,
│   │   │   │                         ForbiddenException, UnauthorizedException, ServiceUnavailableException,
│   │   │   │                         GatewayTimeoutException, TooManyRequestsException
│   │   │   └── Models/               PagedResult<T>, ActorStamp, RowVersionToken, RequestPayloadHash
│   │   ├── Features/                 Feature-first vertical slices (Commands/<UseCase>/, Queries/<UseCase>/, Models/, Common/)
│   │   │   ├── Accounts/             Commands/, Queries/
│   │   │   ├── AuditLogs/            Queries/
│   │   │   ├── Auth/                 Commands/, Queries/
│   │   │   ├── FallbackVideo/        Queries/GetFallbackVideoUpload/, CloudinarySettings, FallbackVideoAssets
│   │   │   ├── FleetCamera/          Commands/, Queries/, Models/
│   │   │   ├── FleetHead/            Commands/, Queries/, Models/
│   │   │   ├── FleetSync/            Commands/SyncFleetTelemetry/, FleetConnectionStatus, RobotConnectionStatusEvaluator
│   │   │   ├── Infrastructure/       Queries/GetInfrastructureHealth/, Models/
│   │   │   ├── Invitations/          Commands/, Queries/, Models/, InvitationPolicy, InvitationIssuer
│   │   │   ├── MapPoi/               Commands/, Queries/, Common/, Models/, PoiImport/{Models/,...}, MapPackage/
│   │   │   ├── PersonalDataRetention/ Commands/, Queries/
│   │   │   ├── Profile/              Commands/, Queries/
│   │   │   ├── RegistrationReview/   Commands/{ApproveRegistration,RejectRegistration,ReviewRosterRow}/, Queries/, Common/
│   │   │   ├── Registrations/        Shared registration invariants & models
│   │   │   ├── Representative/       Commands/, Queries/
│   │   │   ├── RobotCredentials/     Commands/, Queries/
│   │   │   ├── RobotDiagnostics/     Commands/, Queries/{GetTechnicalDashboard/{...,TechnicalDashboardActionBuilder},...}, Models/
│   │   │   ├── RosterEmailCorrection/ Commands/{CorrectRosterEmail,RequestRosterEmailChange,ReviewRosterEmailChange}/, Queries/, Models/
│   │   │   ├── Routes/               Commands/, Queries/, Models/, RouteNavigationConfigurationFactory, LegacyRouteRevision
│   │   │   ├── Simulation/           Commands/PublishPose/
│   │   │   ├── StaffNotifications/   Queries/ListStaffNotifications/
│   │   │   ├── StreamRelay/          Queries/{AuthorizeRelay,GetFallbackVideoPosition,GetFallbackVideoSource,
│   │   │   │                         GetStaffGuideVoiceAccess,GetStudentFallbackAccess,GetStudentGuideVoiceAccess,
│   │   │   │                         GetStudentStreamAccess}/, StreamEntitlement, GuideVoiceEntitlement
│   │   │   ├── StudentQuestions/     Commands/AskStudentQuestion/, Models/, StudentQuestionGate
│   │   │   ├── StudentTour/          Commands/CastStudentVote/, Queries/{GetNarrationAudio,GetStudentRobotPosition,
│   │   │   │                         GetStudentTourView}/, NarrationTiming
│   │   │   ├── TechnicalEvidence/    Queries/GetEvidencePhotoUpload/, TechnicalEvidencePhotos
│   │   │   ├── TourCoverImage/       Queries/GetTourCoverImageUpload/, TourCoverImages
│   │   │   ├── TourEngagement/       Queries/, Models/, TourEngagementCalculator, TourEngagementMetrics,
│   │   │   │                         TourEngagementTimelineBuilder
│   │   │   ├── Tours/                Commands/, Queries/, Models/, TourSchedule, TourVoting, TourStartPreflight
│   │   │   └── TourTalk/             Commands/, Queries/{GetStaffTourTalk,GetViewerTourTalk,GetStaffTourTalkAudio,
│   │   │                             GetViewerTourTalkAudio}/, Models/, TourTalkReadHelpers
│   │   └── DependencyInjection.cs    AddApplication()
│   │
│   ├── SmartCampus.Infrastructure/
│   │   ├── Authentication/           Jwt/, PasswordHashing/, Seeding/{InitialAdminSeeder,InitialAdminSeedResult},
│   │   │                             UsernameNormalization/, FleetRobotAuthenticator, FleetRobotCredential, FleetRobotCredentialHash
│   │   ├── Integrations/             External HTTP & in-memory runtime adapters:
│   │   │   ├── Assistant/            HttpAiAssistantClient, AiAssistantConfiguration
│   │   │   ├── FleetCamera/          InMemoryCameraDemandStore
│   │   │   ├── FleetHead/            InMemoryHeadCommandChannel, InMemoryTourHeadModeStore
│   │   │   ├── FleetSync/            InMemoryFleetTelemetryStore, UnavailableOperatorConsolePresence,
│   │   │   │                         FleetRobotCredentialProvisioner, FleetRobotCredentialProvisionResult
│   │   │   ├── Invitations/          ResendInvitationEmailSender, InvitationCodeService, email templates
│   │   │   ├── RobotDiagnostics/     InMemoryRobotDiagnosticsStore
│   │   │   ├── Speech/               AzureNarrationSpeech, GeminiNarrationSpeech, NarrationSpeechChoice
│   │   │   ├── Tours/                InMemoryTourAutoAdvanceStore
│   │   │   └── TourTalk/             InMemoryTourTalkStore (implements ITourTalkStore)
│   │   ├── Monitoring/               InfrastructureMetricsCollector + HostSystem/Runtime/Backup readers
│   │   ├── Persistence/
│   │   │   ├── ApplicationDbContext.cs               EF-generated context (do not hand-edit)
│   │   │   ├── ApplicationDbContext.Abstractions.cs  IApplicationDbContext + SQL unique-violation translation
│   │   │   ├── EfDatabaseHealthChecker.cs            IDatabaseHealthChecker implementation
│   │   │   ├── Ef*Transaction.cs                     Feature transaction boundaries
│   │   │   ├── Extensions/           QueryablePaginationExtensions (overflow-safe ToPagedResultAsync)
│   │   │   ├── Internal/             SqlAppLock, EfSqlExceptionTranslator, EfTransactionExecutor
│   │   │   ├── Repositories/         Cohesive EF repositories & readers (one class per file: EfTourEngagementReader,
│   │   │   │                         EfStudentQuestionEventRecorder, EfRobotLifecycleManager, RobotRunningTour,
│   │   │   │                         RobotTourImpact, split Map/POI & Robot EF stores)
│   │   │   └── Seeding/              DemoPoiSeeder, DemoPoiSeedResult, DemoPoiFixture
│   │   └── DependencyInjection.cs    AddInfrastructure(configuration) split by subsystem
│   │
│   └── SmartCampus.Api/
│       ├── ApiDocumentation/         Opt-in OpenAPI / Swagger UI (ApiDocumentationSettings, ApiDocumentationExtensions,
│       │                             ApiOperationDetails, ApiOperationDocumentation)
│       ├── BackgroundServices/       Hosted workers (one class per file: FleetCommandRestartRecovery, FleetCommandSweeper,
│       │                             FleetFreshnessMonitor, InvitationEmailWorker, TourAuto*, RosterExpiry*, ...)
│       ├── Cli/                      Explicit CLI & local fixture commands (never auto-run on HTTP boot)
│       ├── Common/
│       │   ├── Authentication/       ApiRolePolicies, ClaimsPrincipalExtensions, CookieRequestOrigin,
│       │   │                         FleetRobotAuthentication, FleetRobotAuthenticationHandler, StudentSessionCookie
│       │   ├── RateLimiting/         ApiRateLimitPolicies, StudentQuestionsRateLimit
│       │   ├── Requests/             CollectionQueryParameters, FormFileReader
│       │   └── Responses/            BaseResponse<T>, PagedResponse<T>, PaginationMetadata
│       ├── Composition/              Modular startup wiring (CliStartupPlan, CliStartupRunner, ApiSecurity,
│       │                             ApiRateLimiting, ApiIntegrations, HealthEndpoints)
│       ├── Controllers/              Thin HTTP controllers (one controller per file) + Controllers/Contracts/
│       │                             for controller-scoped HTTP request/response wire DTOs
│       ├── ExceptionHandling/        GlobalExceptionHandler (persistence-agnostic via IDatabaseErrorClassifier)
│       ├── Hubs/                     SignalR Hubs & collaborators (one type per file: FleetOperationsHub,
│       │                             FleetOperationsAuthorization, HubOperatorConsolePresence, FleetOperationsRobot,
│       │                             FleetOperationsBroadcaster, FleetOperationsProjection, SimulationHub,
│       │                             SimulationBroadcaster, SimulationSnapshot, TourChangeBroadcaster, ...)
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
- Keep controllers cohesive by domain resource (`MapVersionsController`, `PhysicalRobotsController`, `PoiImportsController`, `PoiProposalsController`, `StaffToursController`, `StaffTourHeadController`) and keep controller-scoped HTTP wire request/response DTOs in `SmartCampus.Api/Controllers/Contracts/<TypeName>.cs` rather than appending them to `*Controller.cs`.
- Keep `ApiOperationDocumentation.cs` synchronized whenever controller or action names change.

### 3.5 File & Type Organization Rules

- **Default rule — one top-level type per `.cs` file:** every public or internal `class`, `record`, `struct`, `interface`, or `enum` lives in its own `<TypeName>.cs` file.
- **Feature vertical slices in `SmartCampus.Application/Features/<Feature>/`:**
  - `Commands/<UseCase>/`: `<UseCase>Request.cs` (if applicable), `<UseCase>Command.cs`, `<UseCase>Result.cs` (if applicable), `<UseCase>CommandValidator.cs`, `<UseCase>CommandHandler.cs`.
  - `Queries/<UseCase>/`: `<UseCase>Query.cs`, `<UseCase>QueryValidator.cs` (if applicable), `<UseCase>QueryHandler.cs`, and use-case-specific response DTOs.
  - `Models/`: feature-shared DTOs, view records, and constants (e.g., `Features/Tours/Models/`, `Features/MapPoi/Models/`, `Features/Routes/Models/`, `Features/TourEngagement/Models/`).
  - `Common/`: feature-local shared domain/application rules (e.g., `Features/MapPoi/Common/RobotMapReadiness.cs`).
- **One handler per use case:** never combine multiple unrelated `IRequestHandler<,>` implementations in one class (e.g., `TourTalk` queries are split into `GetStaffTourTalkQueryHandler`, `GetViewerTourTalkQueryHandler`, `GetStaffTourTalkAudioQueryHandler`, and `GetViewerTourTalkAudioQueryHandler`).
- **Documented exceptions to the one-type-per-file rule (kept together intentionally):**
  1. Generic / non-generic C# factory pairs: `BaseResponse.cs` (`BaseResponse` + `BaseResponse<T>`), `PagedResponse.cs` (`PagedResponse` + `PagedResponse<T>`).
  2. Tightly coupled transaction / scope pairs: `IPoiManagementTransaction.cs` (`IPoiManagementTransaction` + `IPoiManagementTransactionScope`), `IRegistrationTransaction.cs` (`IRegistrationTransaction` + `IRegistrationTransactionScope`).
  3. Small `private` nested implementation types inside an owning class (e.g., `Conversation` inside `InMemoryTourTalkStore`, `Visit` inside `TourEngagementCalculator`).
  4. EF Core Database-First generated code (`ApplicationDbContext.cs` and generated `Entities/*.cs` POCOs).

#### Practical Examples (Refactored Layout)

```text
# SignalR Hub & background freshness monitor (Api)
SmartCampus.Api/
├── BackgroundServices/FleetFreshnessMonitor.cs
└── Hubs/
    ├── FleetOperationsAuthorization.cs
    ├── FleetOperationsBroadcaster.cs
    ├── FleetOperationsHub.cs
    ├── FleetOperationsProjection.cs
    ├── FleetOperationsRobot.cs
    └── HubOperatorConsolePresence.cs

# Feature with DIP store & 1-handler-per-query (Application + Infrastructure)
SmartCampus.Application/
├── Common/Abstractions/TourTalk/{ITourTalkStore,TourTalkEntry}.cs
└── Features/TourTalk/
    ├── Commands/SendStaffTalkMessage/{SendStaffTalkMessageCommand,SendStaffTalkMessageCommandValidator,SendStaffTalkMessageCommandHandler}.cs
    ├── Commands/SendViewerTalkMessage/{SendViewerTalkMessageCommand,SendViewerTalkMessageCommandValidator,SendViewerTalkMessageCommandHandler}.cs
    ├── Models/{TourTalkAudio,TourTalkFeed,TourTalkLimits,TourTalkMessageView,TourTalkSenders,TourTalkWindow}.cs
    ├── Queries/GetStaffTourTalk/{GetStaffTourTalkQuery,GetStaffTourTalkQueryHandler}.cs
    ├── Queries/GetViewerTourTalk/{GetViewerTourTalkQuery,GetViewerTourTalkQueryHandler}.cs
    ├── Queries/GetStaffTourTalkAudio/{GetStaffTourTalkAudioQuery,GetStaffTourTalkAudioQueryHandler}.cs
    ├── Queries/GetViewerTourTalkAudio/{GetViewerTourTalkAudioQuery,GetViewerTourTalkAudioQueryHandler}.cs
    └── TourTalkReadHelpers.cs
SmartCampus.Infrastructure/Integrations/TourTalk/InMemoryTourTalkStore.cs
```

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

---

## 6. Documentation Authority & Known Drift

When reconciling repository documents against the current codebase, treat the authoritative source by layer:

- **Business scope baseline**: Report 3 SRS v0.2 adopted via [`docs/decisions/0020-srs-v02-business-baseline-and-technical-staff.md`](../../docs/decisions/0020-srs-v02-business-baseline-and-technical-staff.md) and tracked in [`docs/requirements/srs-v02-backend-gap-register.md`](../../docs/requirements/srs-v02-backend-gap-register.md).
- **Implemented SQL schema**: `backend/database/smart-campus-tour-schema-v1.34.sql` (and `backend/Dockerfile.db-init`), reflecting additive upgrades through ADR-0078 (`v1.27` technical evidence photos), ADR-0090 (`v1.28` robot self-load map), ADR-0092 (`v1.29` robot map scan), robot host identity (`v1.30`), ADR-0092 update (`v1.31` mapping first preview), ADR-0094/0095 (`v1.32` nav and POI check runs) ADR-0096 (`v1.33` bridge version) and ADR-0098/ADR-0095 (`v1.34` route test by robot and POI check photo).
- **Implemented cross-system & backend runtime**: source code plus accepted ADRs under `docs/decisions/` (including ADR-0042/0043/0049/0090 for Fleet Commands v1, Tour execution, and `LoadMap`).

Known stale documentation references (intentionally left untouched in historical/root docs rather than silently rewritten):

1. **`backend/AGENTS.md`**: still references `smart-campus-tour-schema-v1.1.sql` / `v1.2.sql` and describes `/hubs/fleet`, Fleet Commands, and Tour execution runtime as future work, whereas `v1.29` and those endpoints/hubs are implemented under accepted ADRs.
2. **`docs/architecture.md` (§5)**: still cites `smart-campus-tour-schema-v1.26.sql` as the current empty-database snapshot, lagging behind `v1.27` (ADR-0078) and `v1.28` (ADR-0090).
3. **`docs/requirements/srs-v02-backend-gap-register.md`**: last refreshed `2026-11-11` and does not yet index `v1.26`–`v1.28` additions.

Items explicitly marked **PENDING** or requiring approval—such as F-14, branch cutoff, project YAML/frame mapping, global 8/20 Q&A queue, and physical safety acceptance evidence—are **not implemented** and must not be added without explicit authorization.
