using SmartCampus.Application.Common.Abstractions.Messaging;

namespace SmartCampus.Application.Features.MapPoi.Queries.GetMapModelUpload;

/// <summary>ADR-0100 decision 3: signs one direct upload of a .glb for a map version that is not retired.</summary>
public sealed record GetMapModelUploadQuery(Guid MapVersionId) : IQuery<MapModelUploadTicket>;
