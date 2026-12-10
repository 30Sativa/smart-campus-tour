using MediatR;
using SmartCampus.Application.Common.Abstractions.Invitations;
using SmartCampus.Application.Common.Abstractions.Messaging;
using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Application.Common.Abstractions.Speech;
using SmartCampus.Application.Common.Exceptions;
using SmartCampus.Application.Features.Tours;

namespace SmartCampus.Application.Features.StudentTour;

/// <summary>
/// Progress of a RUNNING Tour, copied from its progress columns. <c>Step</c> is the Tour's CurrentStep and is null
/// until the first dispatch writes it. <c>VideoMode</c> (ADR-0075) is LIVE or FALLBACK, as the Operator set it;
/// <c>VideoModeSince</c> is the time of that switch, null while the Tour never switched. <c>NarrationStartsAt</c> is the
/// server time at which the current stop's narration starts, the same moment the headset MC starts its subtitles;
/// null when unknown, and the page then starts reading as soon as it sees the arrival.
/// </summary>
public sealed record StudentTourProgress(string? Step, Guid? CurrentPoiId, Guid? LastArrivedPoiId, bool NeedsAssistance,
    bool IsHeld, string VideoMode = TourVideoModes.Live, DateTimeOffset? VideoModeSince = null,
    DateTimeOffset? NarrationStartsAt = null);
