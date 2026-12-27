using MediatR;
using SmartCampus.Application.Common.Abstractions.Invitations;
using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Application.Common.Exceptions;
using SmartCampus.Application.Features.MapPoi.MapPackage;

namespace SmartCampus.Application.Features.StudentTour.Queries.GetStudentTourMap;

public sealed class GetStudentTourMapQueryHandler(IStudentAccessRepository access, IStudentTourMapReader reader,
    IInvitationCodeService codes, InvitationSettings settings, TimeProvider clock)
    : IRequestHandler<GetStudentTourMapQuery, StudentTourMapImage>
{
    private static UnauthorizedException Invalid() =>
        new("Mã truy cập hoặc phiên không hợp lệ, đã hết hạn hoặc bị thu hồi.");

    private static NotFoundException NotAvailable() =>
        new("Tour này chưa có bản đồ quét của robot.", "MAP_NOT_AVAILABLE");

    public async Task<StudentTourMapImage> Handle(GetStudentTourMapQuery query, CancellationToken ct)
    {
        if (!settings.Enabled || string.IsNullOrEmpty(query.SessionToken)) throw Invalid();
        // The same session rule as /view: a session of another Tour gets the same refusal.
        _ = await access.FindQuestionAccessAsync(query.TourId, codes.Hash("browser-session:" + query.SessionToken),
            clock.GetUtcNow(), ct) ?? throw Invalid();
        var package = await reader.FindMapPackageAsync(query.TourId, ct) ?? throw NotAvailable();
        var pgm = MapPackageImage.ReadPgm(package.PackageBytes, package.ImageFileName) ?? throw NotAvailable();
        return new StudentTourMapImage(pgm, Convert.ToHexString(package.PackageSha256).ToLowerInvariant());
    }
}
