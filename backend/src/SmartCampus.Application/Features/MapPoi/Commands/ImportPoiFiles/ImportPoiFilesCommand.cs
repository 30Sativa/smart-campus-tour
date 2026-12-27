using SmartCampus.Application.Common.Abstractions.Messaging;
using SmartCampus.Application.Features.MapPoi.PoiImport.Models;

namespace SmartCampus.Application.Features.MapPoi.Commands.ImportPoiFiles;

public sealed record ImportPoiFilesCommand(Guid ActorUserId, ImportPoiFilesRequest Request)
    : IPoiMutationCommand<PoiImportResult>, IStaffNoticeCommand, IPoiQueueCommand;
