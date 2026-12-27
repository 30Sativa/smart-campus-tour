using SmartCampus.Application.Common.Abstractions.Messaging;

namespace SmartCampus.Application.Features.StudentTour.Queries.GetStudentTourMap;

/// <summary>
/// ADR-0099: the scanned PGM image of the map the Tour's route revision runs on, for the Viewer 2D map. Same session rule
/// as <c>/view</c>, in any Tour state.
/// </summary>
public sealed record GetStudentTourMapQuery(Guid TourId, string? SessionToken) : IQuery<StudentTourMapImage>;
