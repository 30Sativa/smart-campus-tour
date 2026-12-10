using SmartCampus.Application.Common.Abstractions.Messaging;

namespace SmartCampus.Application.Features.Tours.Commands.ReopenTour;

public sealed record ReopenTourRequest(Guid RequestId, string ExpectedRowVersion, string Reason);
