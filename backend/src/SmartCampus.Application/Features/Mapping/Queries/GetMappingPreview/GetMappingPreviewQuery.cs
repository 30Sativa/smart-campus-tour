using SmartCampus.Application.Common.Abstractions.Mapping;
using SmartCampus.Application.Common.Abstractions.Messaging;

namespace SmartCampus.Application.Features.Mapping.Queries.GetMappingPreview;

public sealed record GetMappingPreviewQuery(Guid SessionId) : IQuery<MappingPreviewFrame>;
