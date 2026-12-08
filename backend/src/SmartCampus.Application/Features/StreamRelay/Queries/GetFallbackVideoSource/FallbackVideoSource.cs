using System.Security.Cryptography;
using System.Text;
using MediatR;
using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Application.Features.FallbackVideo;

namespace SmartCampus.Application.Features.StreamRelay;

/// <summary>What the relay host's on-demand publisher may play for a fallback path.</summary>
public sealed record FallbackVideoSource(RelayDecision Decision, string? Url = null);
