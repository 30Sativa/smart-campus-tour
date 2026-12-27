using SmartCampus.Application.Common.Abstractions.Messaging;
using SmartCampus.Application.Features.Tours.Models;

namespace SmartCampus.Application.Features.Tours.Commands.SetTourVideoMode;

/// <summary>ADR-0075: the Operator switches what Viewers of a RUNNING Tour watch, the live picture or the fallback video.</summary>
public sealed record SetTourVideoModeCommand(Guid Id, Guid Actor, string Mode, string Reason) : ITourMutationCommand<TourMutationResult>;
