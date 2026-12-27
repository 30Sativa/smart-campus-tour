using SmartCampus.Application.Common.Abstractions.Messaging;

namespace SmartCampus.Application.Features.TechnicalEvidence.Queries.GetEvidencePhotoUpload;

/// <summary>The subject always comes from the token; the public ID is under that account's own folder.</summary>
public sealed record GetEvidencePhotoUploadQuery(Guid UserId) : IQuery<EvidencePhotoUploadTicket>;
