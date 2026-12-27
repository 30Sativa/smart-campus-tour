using SmartCampus.Application.Common.Abstractions.Messaging;
using SmartCampus.Application.Features.MapPoi.PoiCheckRuns;

namespace SmartCampus.Application.Features.MapPoi.Commands.StartPoiCheckRun;

public sealed record StartPoiCheckRunCommand(Guid PoiRevisionId, Guid ActorUserId) : ITourMutationCommand<PoiCheckRunView>;
