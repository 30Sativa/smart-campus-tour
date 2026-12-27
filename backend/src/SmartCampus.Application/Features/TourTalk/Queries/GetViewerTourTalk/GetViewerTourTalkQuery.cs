using MediatR;
using SmartCampus.Application.Features.TourTalk.Models;

namespace SmartCampus.Application.Features.TourTalk.Queries.GetViewerTourTalk;

/// <summary>ADR-0070: a Viewer reads the Operator's messages and its own replies.</summary>
public sealed record GetViewerTourTalkQuery(Guid TourId, string? SessionToken, Guid? Epoch, long After) : IRequest<TourTalkFeed>;
