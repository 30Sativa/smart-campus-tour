# AGENTS.md — `backend/`

Read the repo-root `AGENTS.md` first, then this file. It says how to change the backend; it does not describe features.
What exists is in the code, and per feature in the documents listed in section 8. Do not copy schema versions, class
lists or feature status into this file: they went stale here once and misled every later change.

## 1. Stack and projects

C# / .NET 10, ASP.NET Core controllers, MediatR, FluentValidation, EF Core **Database First** on SQL Server, SignalR,
xUnit. Four projects, no other layer:

| Project | Owns | References |
|---|---|---|
| `SmartCampus.Domain` | Generated entity POCOs, handwritten `*.Behavior.cs`, constants, `DomainException` | nothing |
| `SmartCampus.Application` | Use cases, validators, results, and every port (`Common/Abstractions/`) | Domain |
| `SmartCampus.Infrastructure` | EF/SQL, authentication technology, external clients, in-memory stores, monitoring | Application, Domain |
| `SmartCampus.Api` | HTTP, SignalR, hosted workers, CLI, DI composition | Application, Infrastructure |

`backend/docs/ARCHITECTURE.md` explains the structure and the reasons behind it.

## 2. Where code goes

| You add | Put it in |
|---|---|
| A rule or state change of one entity | `Domain/Entities/<Entity>.Behavior.cs` |
| A use case | `Application/Features/<Feature>/{Commands,Queries}/<UseCase>/` — request, validator, handler, its result |
| A rule or DTO shared by use cases of a feature | A folder of that feature named after the topic (`Tours/Scheduling/`, `MapPoi/PoiCheckRuns/`) |
| A repository, store, notifier or client interface | `Application/Common/Abstractions/<Area>/` |
| Its EF implementation / other implementation | `Infrastructure/Persistence/Repositories/` / `Infrastructure/Integrations/<Area>/` |
| A new kind of robot command | A flow in `Application/Features/FleetCommands/Flows/` (section 3) |
| An endpoint and its wire DTOs | `Api/Controllers/` and `Api/Controllers/Contracts/` |
| A hub broadcaster, worker, CLI command | `Api/Hubs/`, `Api/BackgroundServices/`, `Api/Cli/` |

These rules are tests in `backend/tests/SmartCampus.IntegrationTests/Architecture/`; a build that breaks one fails:

- One top-level type per file, the file named after it, the namespace equal to the folder path.
- Projects reference inward only; Domain and Application do not know EF Core, SQL or ASP.NET Core.
- In Api only `Program.cs`, `Composition/` and `Cli/` name an Infrastructure type; controllers never take a repository.
- One handler class serves one request, and every request has one handler.
- A constructor never makes a dependency optional (`IFoo? foo = null`): the container would pass null for a forgotten
  registration and switch the feature off silently. Where doing nothing is right, register a `No…` class.

Change such a test only when the rule itself changes, and say so in the pull request.

Reviewed by people, not by a test:

- A handler loads, asks the entity or a named rule to decide, and saves. When a second handler needs the same rule, move
  the rule to the entity or to a class in the feature; do not copy it and do not call the other handler.
- Do not add an interface for a class with one implementation inside the same project, a service per handler, or global
  `Services/`, `Helpers/`, `DTOs/` folders.
- Do not add `IRepository<T>`, a generic CRUD base, AutoMapper, Result/Specification/aggregate-root/domain-event
  frameworks, reflection query engines, a message broker, or another project, without an ADR.
- A handler or flow reads and writes `RobotCommands` through `IRobotCommandRepository` only. Two repositories that assign a
  map queue its LoadMap in their own transaction (`EfRobotMapAssignmentManager`, `EfMapVersionRepository`); do not add a third.

## 3. Current model and fleet boundary

- The schema is the newest `backend/database/smart-campus-tour-schema-v*.sql`, the version named by `ARG VERSION` in
  `backend/Dockerfile.db-init`. Business target and gaps: `docs/requirements/campus-tour-scope.md` and
  `docs/requirements/srs-v02-backend-gap-register.md` under ADR-0020. A target is not an implemented feature. Do not
  implement F-14, branch cutoff or project YAML/frame mapping while they are PENDING.
- The backend owns POIs and navigation targets, robot assignment and Tour progression (ADR-0005). The robot bridge only
  translates. No ROS type enters the backend and no controller calls a robot client.
- **Telemetry** (Fleet Sync, ADR-0019, `backend/docs/fleet-sync.md`) stays in memory. Never write poses to SQL, and never
  put a command in its reply.
- **Commands** (Fleet Commands v1, ADR-0042, `backend/docs/fleet-commands.md`) are rows of `RobotCommands` that the robot
  polls. `FleetCommands:Enabled` is off by default. Poll, result and sweeper are one protocol: each command family
  (mapping, map load, Nav2, POI check, route test, Tour) is one flow, and `RobotCommandFlows` is the only place that
  chooses it. A new family adds a flow there; it does not add a branch to the three handlers.
- Operator head buttons use Fleet Head v1 (ADR-0045, in memory, off by default). Never route them through `RobotCommands`.
- An acknowledged cancel or an ended Tour does not prove the robot stopped. A Tour that ends early keeps the robot until
  Staff releases the inspection. Do not weaken a readiness gate, a robot claim or robot authorization.
- Robots authenticate with the `FleetRobot` scheme. Users cannot submit robot state. The credential provisioner uses its
  own database role; never put that connection string in the API configuration.
- `Tour.CreatedByUserId` is attribution only; the assigned Operator is explicit.

## 4. Request, persistence, and response flow

`Controller → ISender → notifications → validation → feature transaction → UnitOfWork → handler`. The order is set in
`backend/src/SmartCampus.Application/DependencyInjection.cs`.

- `UnitOfWorkBehavior` saves once after an `ICommand<T>` handler succeeds. Do not save in a repository or a handler, except
  a flush that a foreign key or a filtered unique index needs inside the transaction. The robot credential, lifecycle and
  map-assignment managers own a serializable transaction and save themselves; do not copy that shape for new use cases.
- A query (`IQuery<T>`) does not write. The one exception is `GetTour`, which records that the Operator is present.
- A command chooses its transaction by its marker interface: `ITourMutationCommand<T>`, `IPoiMutationCommand<T>`,
  `IRegistrationMutationCommand<T>`, `IRouteMutationCommand<T>` (serializable), `IAccountTransactionRequest`. A SQL
  deadlock or lock timeout becomes a 409 there.
- **Lock order.** Lock the root before reading what you decide on: Tour, then registration and rows; Tour → Route →
  POIs → map version; area → robot → mapping session → command; robot → command → its run. Take the lock from the repository method that owns it
  (`IRegistrationRepository.LockRegistrationAsync`, `LockTourAsync`, …); do not lock the same rows by another path. A
  value read before the lock is read again behind it. SQL application locks go through `SqlAppLock`.
- Retried requests: a write that a client may send twice takes a `requestId` and answers a replay from its audit receipt.
  Compare `expectedRowVersion` with `RowVersionToken` after the lock.
- External HTTP (email, assistant, speech) is never inside a SQL transaction. The email worker commits its claim, sends,
  then records the result; an uncertain send is not retried.
- Notifications leave after the commit, through the notification behaviors or a broadcaster.
- Errors: throw the Application exceptions (`NotFoundException` 404, `ConflictException` 409, …) with a stable `code`;
  `GlobalExceptionHandler` maps them. No HTTP type in Domain or Application. Responses use `BaseResponse<T>` or
  `PagedResponse<T>`; never return an entity. Collections use `CollectionQueryParameters` with `Page >= 1`,
  `1 <= Size <= 100` and a sort whitelist.
- Never log or return visitor names, contact details, roster rows, tokens, SQL text or stack traces.

## 5. Database First and local configuration

- A schema change needs an ADR first, then: the SQL snapshot and an additive patch in `backend/database/`, the project's
  database process, `backend/scripts/scaffold-db`, and a review of the generated diff. No EF migration.
- Never hand-edit `Domain/Entities/<Entity>.cs` that the scaffold writes, or `ApplicationDbContext.cs`. Handwritten parts
  are the `.Behavior.cs` partials and `ApplicationDbContext.*.cs`.
- After a scaffold check navigation cardinality: EF reads a filtered unique index as one-to-one.
- `scaffold-db` reads only `SMARTCAMPUS_DB_CONNECTION` and needs `dotnet-ef` 10.x. The API reads
  `ConnectionStrings:DefaultConnection` from the environment or User Secrets. Never commit a connection string.
- See `backend/database/README.md` for snapshots, patches and database roles.

## 6. Authentication and realtime placement

- Login, refresh and logout: Application owns the use cases, Infrastructure the hashing, JWT and token storage, Api the
  cookie and HTTP. Refresh does not rotate the token. An account has exactly one supported role. The contract is in
  [`docs/architecture.md` Section 3.0](../docs/architecture.md#30-user-account-authentication-api-implemented).
- Protect an endpoint with `ApiRolePolicies` and a rate limit with `ApiRateLimitPolicies`. Changing who may call an endpoint
  is a business decision, not a refactor.
- Hubs live in `Api/Hubs/` and require a JWT for their role. Application does not know SignalR: it calls a notifier
  interface, and Api implements it with a broadcaster.

## 7. Tests, verification, and limits

- `tests/SmartCampus.UnitTests/`: Domain and Application without a database. Shared doubles are in `Support/`: `Stub` for a
  boundary a test barely touches, `InMemoryRobotCommands`, `FleetCommandHarness`, `FleetHandlers`. Extend them instead of
  writing another proxy.
- `tests/SmartCampus.IntegrationTests/`: DI, EF mapping, HTTP, architecture rules and SQL. A test container starts from
  `AddApplication().AddInfrastructure(…)` and replaces what the test controls; it does not list registrations again.
- SQL tests need `SMARTCAMPUS_SCHEMA_TEST_CONNECTION` (a login that may create databases). Without it they are skipped:
  say so when you report. A change to a query, a lock or a transaction is not verified until they ran.
- Before reporting done run `scripts/verify backend` from the repo root. It restores in locked mode, builds with warnings
  as errors and runs the tests. Do not silence a warning or weaken a test to pass it.
- Robot behaviour is `READY FOR HARDWARE TEST`, never `DONE`.
- A change to an API route, error code, SignalR event or fleet message must also change `docs/architecture.md`, and
  `ApiOperationDocumentation.cs` for HTTP.

## 8. Feature documents

| Topic | Document |
|---|---|
| Structure and reasons | `backend/docs/ARCHITECTURE.md` |
| Tours, readiness, execution | `backend/docs/admin-tour-management.md`, `docs/architecture.md` section 3 |
| Maps, POIs, routes | `backend/docs/map-poi-versioning.md`, `backend/docs/route-revisions.md` |
| Robots | `backend/docs/fleet-sync.md`, `fleet-commands.md`, `fleet-head.md`, `fleet-camera.md` |
| Registration, invitations | `backend/docs/representative-registration.md`, `registration-review.md`, `invitations-resend.md` |
| Deployment, CI | `backend/docs/ec2-deployment.md`, `backend/docs/ci-build-cache.md` |
| Decisions | `docs/decisions/` |
