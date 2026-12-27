namespace SmartCampus.Application.Features.TechnicalEvidence.Queries.GetEvidencePhotoUpload;

/// <summary>
/// What a Technical page needs to send one evidence photo straight to Cloudinary (ADR-0078): POST the file with every
/// field of <see cref="Fields"/> to <see cref="UploadUrl"/>, then send <see cref="StoredUrl"/> in the record's
/// <c>evidencePhotoUrls</c>. The photo never passes through the API.
/// </summary>
public sealed record EvidencePhotoUploadTicket(string UploadUrl, IReadOnlyDictionary<string, string> Fields, string StoredUrl,
    long MaxBytes, int MaxPhotos);
