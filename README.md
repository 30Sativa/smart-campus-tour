<div align="center">

<h1>CampusTour DT-AMR</h1>
<p><strong>Smart Campus Tour · Explore a real campus from wherever you are.</strong></p>
<p>A remote campus-tour platform connecting an autonomous mobile robot,<br>an operational Digital Twin and a private AI tour assistant.</p>

<p>
  <img src="https://img.shields.io/badge/Stage-Research%20prototype-356579?style=flat-square" alt="Stage: research prototype">
  <img src="https://img.shields.io/badge/ROS%202-Humble-22314E?style=flat-square&amp;logo=ros&amp;logoColor=white" alt="ROS 2 Humble">
  <img src="https://img.shields.io/badge/Integration-Web%20%C2%B7%20AI%20%C2%B7%20Robotics-476B54?style=flat-square" alt="Web, AI and Robotics integration">
</p>

<p>
  <a href="#the-experience">The experience</a> ·
  <a href="#product-showcase">Showcase</a> ·
  <a href="#system-architecture">Architecture</a> ·
  <a href="#meet-our-team">Team</a> ·
  <a href="#getting-started">Getting started</a> ·
  <a href="#documentation">Documentation</a>
</p>

<a href="web/public/videos/robot-intro.mp4">
  <img src="web/public/videos/robot-intro.jpg" width="960" alt="CAD visualization of the CampusTour robot with its rotating camera head and Quest headset">
</a>
<p><sub>Robot design visualization · <a href="web/public/videos/robot-intro.mp4">Watch the 18-second CAD animation</a><br>This is a rendered model, not footage of a physical tour.</sub></p>

</div>

## The experience

CampusTour DT-AMR brings prospective students into a campus visit through their browser. An autonomous mobile robot (AMR) travels between points of interest (POIs), while remote viewers follow the camera feed, see its position on a 2D map and explore campus information through narration and private text Q&A. Campus staff prepare and supervise the visit through a web console and 3D Operational Digital Twin.

An in-person visit requires travel, coordinated schedules and staff availability. A recorded walkthrough offers limited participation. CampusTour is designed to bridge that gap with a visit to a real place, supervised by an assigned Operator, with room for individual questions. Its current scope is **one surveyed indoor floor and one physical AMR**; broader access and engagement benefits remain goals to evaluate.

### From invitation to exploration

1. **Prepare the campus.** Technical Staff manage map versions and record robot, POI and route checks. Staff prepare route revisions and narration, with a second Staff member approving the narration.
2. **Organize the visit.** Staff schedule a tour and assign an Operator. A School Representative registers viewing points: an individual student on their own device or a shared projector room. Staff review the invitation rows.
3. **Join in the browser.** Invited viewers enter an access code. The viewer interface combines video, robot position and narration; individual invitations also provide private text Q&A. Shared-screen spectators do not need separate roster entries.
4. **Supervise the journey.** The Operator checks readiness and controls tour progression. The backend coordinates each navigation leg; the robot executes it locally. On routes configured for viewer choice, a ballot can determine the next POI.

> **Implementation snapshot — 1 December 2026.** These workflows have code in this repository. Physical end-to-end acceptance, feature switches and the remaining requirements below still determine what can run in a real demonstration.

## Key capabilities

| Capability | What the repository implements |
|---|---|
| **A coordinated group visit** | Representative registration, row-level review, capacity checks, invitation delivery/support and device-bound viewer sessions. Individual and shared-screen invitations have distinct access rules. |
| **Versioned tour preparation** | Map packages, POI and route revisions, Technical Staff verification records, route-test evidence and separately approved narration. Readiness checks connect a tour to its prepared configuration. |
| **A connected viewing experience** | Quest camera streaming through a token-gated media relay, a 2D robot map, browser narration and Operator-selected fallback video. Fallback recordings are visibly labelled. |
| **Private campus Q&A** | A backend-mediated Python assistant uses approved campus content and POI context, with provider adapters, time budgets, rate limits, caching and fallback responses. The current implementation supports Claude as well as other adapters. |
| **Operational Digital Twin** | A Three.js campus scene, calibrated physical-robot telemetry, follow camera, trails, tour progress and optional camera preview. Local patrol simulation is a separate demonstration mode. |
| **Robotics and embedded control** | ROS 2/Nav2 navigation, LiDAR localization, wheel/IMU state estimation, supplementary depth/person perception, USB communication with an STM32 motor controller and a PAN/TILT camera head. |

### What is still being validated

**Implemented does not mean physically accepted.** Tour orchestration and robot-polled commands exist, but dispatch is off by default and physical operation requires the documented safety evidence. Automated tests, browser simulation and a robot's command acknowledgement do not establish a safe physical stop.

| Workstream | Current boundary / next step |
|---|---|
| **Physical tour integration** | Complete the robot safety gates and real tour acceptance, including media/session revocation checks. See [robot acceptance and testing](robot/docs/README.md) and [the safety decision](docs/decisions/0049-m2-3-robot-local-safety.md). |
| **AI policy and voice** | Current text answers are provider-generated from approved content. The target approved-answer-bank policy and global 8-executing/20-total queue remain gaps. Live student speech input and the full STT/TTS assistant pipeline are pending. |
| **Interactive and fallback behavior** | Next-POI voting has backend/web code; its decision record remains proposed and requires a real Workflow C run. Fallback switching and per-POI marks exist; automatic seeking to the current POI is deferred. |
| **Fleet-scale research** | `digital-twin/` contains a .NET emulator foundation, not an implemented fleet-load generator. Multi-robot synchronization experiments and capacity/latency claims await execution. The web's local simulated robots are not that benchmark. |
| **Future exploration** | Multilingual assistance, predictive simulation, replay and what-if research engines are outside the current core delivery. |

The [requirements and gap register](docs/requirements/srs-v02-backend-gap-register.md) records the detailed differences between target behavior, code and acceptance evidence.

## Product showcase

### A campus model for operational awareness

| 3D campus view | Overhead view |
|:---:|:---:|
| <img src="web/docs/images/digital-twin-performance/3d-after.png" width="460" alt="Digital Twin campus model with two fixed sample robot positions"> | <img src="web/docs/images/digital-twin-performance/overhead-after.png" width="460" alt="Overhead Digital Twin view of the campus floor and sample robots"> |

These are existing application captures from the [Digital Twin performance review](web/docs/digital-twin-performance.md), taken with fixed sample poses. They illustrate the interface and model, rather than proving a live two-robot deployment. The review documents model compression, on-demand rendering and measurements with their test conditions.

**Showcase to complete:** add a real AMR photograph, current viewer/Operator screenshots and a physical end-to-end tour video. The CAD animation above is available now; a public live-demo address has not been supplied.

## System architecture

The platform joins five deploy units around one ASP.NET Core backend. Business transactions stay together in SQL Server; the Python assistant and media relay have separate service boundaries. Navigation and motor control remain on the robot.

```mermaid
flowchart TB
    Web["web/ · React<br/>Viewers · role workspaces · 3D Twin"]
    API["backend/ · ASP.NET Core<br/>Tour coordination + access control"]
    DB[("SQL Server<br/>Versioned configuration + tour records")]
    AI["ai-assistant/ · Python<br/>Private text Q&A → LLM provider"]
    Robot["robot/ · Fleet bridge + ROS 2 / Nav2<br/>Local navigation + STM32 control"]
    Relay["MediaMTX relay<br/>Quest live feed + fallback video"]
    Research["digital-twin/ · .NET foundation<br/>Fleet emulator / research"]

    Web <-->|"HTTPS + SignalR operations"| API
    API <--> DB
    API -->|"Private HTTP"| AI
    API <-->|"HTTPS telemetry / separate command polling"| Robot
    Robot -->|"Video uplink"| Relay
    Relay -->|"WebRTC / WHEP"| Web
    Relay -.->|"Authorize + recheck"| API
    Research -.->|"Planned synthetic load"| API
```

Three boundaries make the integration meaningful:

- **The backend owns tour intent; ROS owns movement.** Command intent and results are tracked durably, with idempotent retries and reconciliation. Fleet Sync carries telemetry; command delivery uses a separate contract. Browsers do not join the robot's ROS graph.
- **Preparation is tied to evidence.** Versioned maps, POIs, route tests and narration approvals connect content authoring to operational readiness. A saved configuration alone is not physical verification.
- **AI stays outside motion control.** Private Q&A runs on the server and receives no invitation codes, roster or session identity. Robot-side person perception serves navigation; it is a separate subsystem from the conversational assistant.

Explore the [system architecture](docs/architecture.md), [component/deployment diagrams and ERDs](docs/diagrams/README.md), and [decision records](docs/decisions/README.md) for the full contracts and their status.

## Technology stack

| Component | Technologies | Responsibility |
|---|---|---|
| **Web & 3D experience** | <img src="https://img.shields.io/badge/React-20232A?logo=react&amp;logoColor=61DAFB" alt="React"> <img src="https://img.shields.io/badge/TypeScript-3178C6?logo=typescript&amp;logoColor=white" alt="TypeScript"> <img src="https://img.shields.io/badge/Three.js-222222?logo=threedotjs&amp;logoColor=white" alt="Three.js"><br>Vite · React Three Fiber · Tailwind CSS · TanStack Query · Zustand | Viewer and role-based workspaces, state synchronization and the operational 3D scene. Deployment configuration targets Vercel. |
| **Backend & data** | <img src="https://img.shields.io/badge/.NET%2010-512BD4?logo=dotnet&amp;logoColor=white" alt=".NET 10"><br>ASP.NET Core · SignalR · MediatR · FluentValidation · EF Core · SQL Server | Modular API, authentication, tour transactions, invitations and fleet coordination. Database First schema; AWS EC2 deployment tooling. |
| **AI assistant** | <img src="https://img.shields.io/badge/Python-3776AB?logo=python&amp;logoColor=white" alt="Python"><br>Starlette · Pydantic · Uvicorn · Anthropic SDK / provider adapters | Private text dialogue with content context and bounded provider calls; deployed separately from ROS. |
| **Robot autonomy** | <img src="https://img.shields.io/badge/ROS%202-22314E?logo=ros&amp;logoColor=white" alt="ROS 2"><br>Humble · Nav2 · AMCL · SLAM Toolbox · robot_localization · Gazebo · C++ / Python | Native Ubuntu 22.04 MiniPC runtime; RPLiDAR A3M1, BNO085 and supplementary Orbbec Astra Pro perception. |
| **Embedded & media** | <img src="https://img.shields.io/badge/STM32-03234B?logo=stmicroelectronics&amp;logoColor=white" alt="STM32"><br>STM32G431 · C · USB CDC · STEP/DIR<br>Meta Quest 3 · ADB · FFmpeg · MediaMTX · WebRTC | Real-time motor/head control, sensor feedback and browser video delivery. |
| **Research & verification** | .NET emulator scaffold · xUnit · Vitest · Testing Library · Playwright · Python unittest · Ruff · GitHub Actions | Deploy-unit checks, protocol/simulation tests and the foundation for future fleet-load experiments. |

## Meet Our Team

<p align="center">CampusTour DT-AMR · Capstone Project Team · FPT University</p>

<!-- Names and group roles follow the project register; GitHub profiles are confirmed. Replace bracketed expertise/contribution fields with confirmed details. Circular thumbnails are snapshots of the public GitHub avatars. -->
<table align="center">
  <tr>
    <td align="center" width="33%">
      <a href="https://github.com/30Sativa"><img src=".github/readme/avatars/30sativa.png" width="112" height="112" alt="GitHub avatar of 30Sativa"></a><br>
      <strong>Mai Van Thanh</strong><br>
      <sub>Team Leader</sub><br><br>
      <strong>Expertise</strong><br>[Areas of expertise]<br>
      <strong>Contribution</strong><br>[Main project contributions]<br><br>
      <a href="https://github.com/30Sativa">@30Sativa</a>
    </td>
    <td align="center" width="33%">
      <a href="https://github.com/ThanhQuanBa"><img src=".github/readme/avatars/thanhquanba.png" width="112" height="112" alt="GitHub avatar of ThanhQuanBa"></a><br>
      <strong>Quan Ba Thanh</strong><br>
      <sub>Team Member</sub><br><br>
      <strong>Expertise</strong><br>[Areas of expertise]<br>
      <strong>Contribution</strong><br>[Main project contributions]<br><br>
      <a href="https://github.com/ThanhQuanBa">@ThanhQuanBa</a>
    </td>
    <td align="center" width="33%">
      <a href="https://github.com/Noir-kid"><img src=".github/readme/avatars/noir-kid.png" width="112" height="112" alt="GitHub avatar of Noir-kid"></a><br>
      <strong>Nguyen The Son</strong><br>
      <sub>Team Member</sub><br><br>
      <strong>Expertise</strong><br>[Areas of expertise]<br>
      <strong>Contribution</strong><br>[Main project contributions]<br><br>
      <a href="https://github.com/Noir-kid">@Noir-kid</a>
    </td>
  </tr>
</table>

<div align="center">

<h3>Project Supervisor</h3>
<p><strong>Lâm Hữu Khánh Phương</strong><br>Lecturer · FPT University</p>

</div>

## Getting started

### Explore the web interface

Use Node.js compatible with the pinned frontend dependencies (currently Node **22.22.2+ in the 22.x line**, **24.15.0+ in the 24.x line**, or **26+**). From the repository root:

```bash
cd web
npm ci
npm run dev
```

Open [localhost:5173](http://localhost:5173) for the public site. For backend-connected screens, copy the shared environment declarations to a local override and set `VITE_API_BASE_URL` to your local API's HTTPS origin; follow the [web setup guide](web/README.md). Accounts must be provisioned; this is not public self-registration. Labelled demonstration screens use sample data and do not operate a physical robot.

### Choose your integration path

| Start here | Guide |
|---|---|
| Backend, database and local services | [Backend development guide](backend/AGENTS.md) · [Database schema and upgrade history](backend/database/README.md) |
| Private Q&A service | [Assistant setup](ai-assistant/AGENTS.md) · [Local viewer Q&A fixture](backend/docs/student-ai-local.md) — fixture data, not a physical tour |
| Robot simulation or hardware preparation | [Robot setup](robot/README.md) · [Operating workflows](robot/docs/workflows.md) · [Testing and evidence](robot/docs/README.md) |
| Fleet emulator research foundation | [Research status and boundaries](digital-twin/README.md) |

There is no single command that starts every deploy unit. Configure credentials locally using each unit's guide; never place service keys in frontend variables. Robot motion requires the hardware runbooks and safety gates.

### Verify a checkout

From the repository root, in a Bash-capable shell with the relevant runtimes and dependencies installed:

```bash
bash scripts/verify                  # all five deploy units
bash scripts/verify web              # one deploy unit
```

Checks are owned by each deploy unit. SQL integration tests require an explicitly configured disposable database; ROS builds require a sourced Humble environment. Skipped tiers are not verification, and physical behavior requires separate evidence. See [verification guidance](scripts/AGENTS.md).

## Documentation

| Looking for… | Start here |
|---|---|
| The document map and reading order | [Documentation guide](docs/README.md) |
| Product scope, user journeys and delivery gaps | [Detailed scope](docs/requirements/campus-tour-scope.md) · [UI flow](docs/requirements/campus-tour-ui-flow.md) · [Gap register](docs/requirements/srs-v02-backend-gap-register.md) |
| System design and rationale | [Architecture](docs/architecture.md) · [Decision records](docs/decisions/README.md) · [Diagrams](docs/diagrams/README.md) |
| Data model and HTTP contracts | [Database history](backend/database/README.md) · [OpenAPI snapshot](docs/api/openapi.v1.json) |
| Robot/backend integration | [Fleet Sync telemetry](docs/contracts/fleet-sync/v1/README.md) · [Fleet Commands](docs/contracts/fleet-commands/v1/README.md) |
| Component implementation guides | [Web](web/README.md) · [Backend](backend/AGENTS.md) · [Robot](robot/README.md) · [AI assistant](ai-assistant/AGENTS.md) · [Fleet research](digital-twin/README.md) |
| Contribution and verification rules | [Repository agent/contributor guide](AGENTS.md) · each deploy unit's `AGENTS.md` · [Verification dispatcher](scripts/verify) |

Requirements describe the target product; code and SQL describe implementation. Decision records, dated test evidence and the gap register qualify what has actually been accepted or exercised. Some local guides preserve earlier milestones; check their status before treating them as the current system contract.
