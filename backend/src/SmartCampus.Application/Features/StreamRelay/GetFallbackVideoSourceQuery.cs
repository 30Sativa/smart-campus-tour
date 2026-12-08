using System.Security.Cryptography;
using System.Text;
using MediatR;
using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Application.Features.FallbackVideo;

namespace SmartCampus.Application.Features.StreamRelay;

/// <summary>
/// ADR-0063: asked by the relay host's on-demand ffmpeg, with the relay key, when the first viewer opens
/// <c>fallback-{tourId}</c>. Answers the signed Cloudinary URL of that Tour's fallback video while the Tour is RUNNING.
/// Only a reference made by the Staff upload (<see cref="FallbackVideoAssets.StoredUrl"/>) is ever played, so the relay
/// host never fetches an address someone typed. In memory and read-only: not an ICommand.
/// </summary>
public sealed record GetFallbackVideoSourceQuery(string? RelayKey, string? Path) : IRequest<FallbackVideoSource>;
