namespace SmartCampus.Application.Features.MapPoi.Queries.GetMapModelUpload;

/// <summary>
/// What the Technical page needs to send one model straight to Cloudinary: POST the file with every field of
/// <see cref="Fields"/> to <see cref="UploadUrl"/>, then save <see cref="StoredUrl"/>. Above <see cref="BudgetBytes"/> the
/// page warns; above <see cref="MaxBytes"/> Cloudinary and the save refuse it.
/// </summary>
public sealed record MapModelUploadTicket(string UploadUrl, IReadOnlyDictionary<string, string> Fields, string StoredUrl,
    int MaxBytes, int BudgetBytes);
