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
  <a href="#overview">Overview</a> ·
  <a href="#product-showcase">Showcase</a> ·
  <a href="#key-features">Features</a> ·
  <a href="#system-architecture">Architecture</a> ·
  <a href="#meet-our-team">Team</a> ·
  <a href="#project-status-and-roadmap">Status</a> ·
  <a href="#documentation">Docs</a>
</p>

<img src=".github/readme/campustour-hero.png" width="960" alt="CampusTour robot with its Quest camera head in an AI-generated sunlit campus atrium, based on the original CAD design">
<p><sub>AI-assisted concept illustration · <a href="web/public/videos/robot-intro.mp4">Original 18-second CAD animation</a></sub></p>

</div>

## Overview

CampusTour DT-AMR connects a **physical autonomous mobile robot, a remote campus tour, an Operational Digital Twin and a private AI assistant** into one supervised experience. Prospective students join through a browser to watch the campus camera, follow narrated points of interest and ask individual questions; staff prepare the visit and monitor the robot through the web console.

The project is designed to make a campus visit accessible without the trip, while retaining interaction with a real place. The current scope is **one surveyed indoor floor and one physical AMR**.

## Product showcase

| Viewer invitation experience | Operational Digital Twin |
|:---:|:---:|
| <a href=".github/readme/showcase/viewer-entry.png"><img src=".github/readme/showcase/viewer-entry.png" width="460" alt="CampusTour viewer invitation page with access-code entry, captured from the local web application"></a> | <a href="web/docs/images/digital-twin-performance/3d-after.png"><img src="web/docs/images/digital-twin-performance/3d-after.png" width="460" alt="CampusTour 3D Operational Digital Twin showing the campus floor and fixed sample robot poses"></a> |

The viewer screen is a local application capture with a test API response; the Twin capture uses fixed sample poses. Click either image for full size. [Watch the robot CAD animation](web/public/videos/robot-intro.mp4) for the mechanical design; physical-robot photos and an end-to-end tour recording are still to be published.

**Engineering highlight:** the documented Twin optimization reduced model download from **16.6 MB to 1.7 MB**, alongside on-demand rendering. See the [measurements and test conditions](web/docs/digital-twin-performance.md).

## Key features

| Experience | Value delivered by the implementation |
|---|---|
| **Explore remotely** | Invitation-based browser access, Quest camera streaming, POI narration and clearly labelled fallback video. |
| **See the operation** | A 3D campus view brings robot telemetry, trails, follow camera and tour progress into the Staff workspace. |
| **Ask privately** | Individual viewers can ask text questions using campus content and POI context through the backend-mediated AI assistant. |
| **Prepare a repeatable visit** | Versioned maps, POIs and routes connect scheduling to Technical Staff evidence and separately approved narration. |
| **Connect software to motion** | ROS 2/Nav2 navigation combines LiDAR localization, wheel/IMU state estimation and STM32 motor/head control. The Operator supervises tour progression. |

Feature availability depends on the configuration and acceptance gates in [Project status and roadmap](#project-status-and-roadmap).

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

<!-- Roles and responsibility areas confirmed by the team leader. GitHub profiles were confirmed by the team. -->
<table align="center">
  <tr>
    <td align="center" valign="top" width="33%">
      <a href="https://github.com/30Sativa"><img src=".github/readme/avatars/30sativa.png" width="112" height="112" alt="GitHub avatar of 30Sativa"></a><br>
      <strong>Mai Van Thanh</strong><br>
      <sub>Team Leader</sub><br><br>
      Backend services · DevOps<br>Robot integration<br><br>
      <a href="https://github.com/30Sativa">@30Sativa</a>
    </td>
    <td align="center" valign="top" width="33%">
      <a href="https://github.com/ThanhQuanBa"><img src=".github/readme/avatars/thanhquanba.png" width="112" height="112" alt="GitHub avatar of ThanhQuanBa"></a><br>
      <strong>Quan Ba Thanh</strong><br>
      <sub>Frontend &amp; AI</sub><br><br>
      Web and Digital Twin experience<br>Campus Q&amp;A assistant<br><br>
      <a href="https://github.com/ThanhQuanBa">@ThanhQuanBa</a>
    </td>
    <td align="center" valign="top" width="33%">
      <a href="https://github.com/Noir-kid"><img src=".github/readme/avatars/noir-kid.png" width="112" height="112" alt="GitHub avatar of Noir-kid"></a><br>
      <strong>Nguyen The Son</strong><br>
      <sub>CAD &amp; Mechanical Design</sub><br><br>
      Robot drawings<br>Mechanical development<br><br>
      <a href="https://github.com/Noir-kid">@Noir-kid</a>
    </td>
  </tr>
</table>

<div align="center">

<h3>Project Supervisor</h3>
<p><strong>Lâm Hữu Khánh Phương</strong><br>Lecturer · FPT University</p>

</div>

## Project status and roadmap

**Research prototype · 1 December 2026.** Core software paths are implemented; complete physical tour acceptance is still pending. Robot dispatch is off by default until the required safety evidence is recorded.

| Workstream | Next milestone |
|---|---|
| **Physical integration** | Validate the supervised tour, safety gates and live/fallback access revocation on hardware. Publish the real robot/demo evidence. |
| **AI assistant** | Align provider-generated text replies with the target approved-answer-bank policy; complete queued admission and student voice input. |
| **Interactive tours** | Validate implemented next-POI voting in a real tour; its decision record remains proposed. Automatic fallback seeking to the current POI is deferred. |
| **Fleet research** | Implement the external emulator and run synchronization/load experiments. Browser patrol simulation and the current .NET scaffold do not establish fleet capacity. |

Multilingual assistance, predictive simulation and research replay remain outside the current core delivery. See the [requirements and gap register](docs/requirements/srs-v02-backend-gap-register.md), [robot safety gates](docs/decisions/0049-m2-3-robot-local-safety.md) and [fleet research status](digital-twin/README.md) for scope and evidence.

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

Requirements describe the target; code, SQL and dated test evidence establish implementation and verification status. Start with the documentation guide when they differ.
