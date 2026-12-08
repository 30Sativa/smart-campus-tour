using System.Security.Cryptography;
using System.Text;
using MediatR;
using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Application.Features.Tours;

namespace SmartCampus.Application.Features.StreamRelay;

/// <summary>
/// ADR-0075 stage 2: asked by the relay host's fallback publisher, with the relay key, when it starts and then every few
/// seconds while it runs. The publisher starts ffmpeg at <see cref="FallbackVideoPosition.StartSeconds"/> and restarts it
/// there when the <see cref="FallbackVideoPosition.Segment"/> changes. The robot's progress does not move the recording:
/// only the Operator's choice does (update 2026-12-04). Read-only: not an ICommand.
/// </summary>
public sealed record GetFallbackVideoPositionQuery(string? RelayKey, string? Path) : IRequest<FallbackVideoPosition>;
