using MediatR;
using SmartCampus.Application.Common.Abstractions.Invitations;
using SmartCampus.Application.Common.Abstractions.Messaging;
using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Application.Common.Abstractions.Speech;
using SmartCampus.Application.Common.Exceptions;
using SmartCampus.Application.Features.Tours;

namespace SmartCampus.Application.Features.StudentTour;

/// <summary>
/// <see cref="Ballot"/> is null when the route does not vote or no POI is current (ADR-0065). An open ballot is
/// <c>Paused</c> while the Tour plays the fallback video (ADR-0075). <see cref="ServerTime"/> is the server clock when it
/// answered, so the page can place <c>NarrationStartsAt</c> on its own clock. <see cref="MapKey"/> (ADR-0091) is the map of
/// the route revision the Tour runs, null when unknown. <see cref="Map"/> (ADR-0099) places map-frame poses on the image
/// served by <c>/map</c>; null exactly when <c>/map</c> answers 404. <see cref="Model"/> (ADR-0100) is the active
/// uploaded 3D model of that map version with its fit; null when there is none.
/// </summary>
public sealed record StudentTourView(IReadOnlyList<StudentTourStop> Stops, StudentTourProgress? Progress, TourBallotView? Ballot = null,
    DateTimeOffset? ServerTime = null, string? MapKey = null, StudentTourMap? Map = null,
    StudentTourModel? Model = null);
