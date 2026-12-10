using SmartCampus.Application.Common.Abstractions.Messaging;

namespace SmartCampus.Application.Features.Tours.Commands.EndTourEarly;

public sealed record EndTourEarlyRequest(Guid RequestId, string ExpectedRowVersion, string Reason);
