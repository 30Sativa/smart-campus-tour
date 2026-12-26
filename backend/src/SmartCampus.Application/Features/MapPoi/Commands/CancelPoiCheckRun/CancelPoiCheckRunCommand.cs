using SmartCampus.Application.Common.Abstractions.Messaging;
using SmartCampus.Application.Features.MapPoi.PoiCheckRuns;

namespace SmartCampus.Application.Features.MapPoi.Commands.CancelPoiCheckRun;

public sealed record CancelPoiCheckRunCommand(Guid RunId, Guid ActorUserId) : ITourMutationCommand<PoiCheckRunView>;
