using System.IO.Compression;
using MediatR;
using Microsoft.AspNetCore.Mvc;
using SmartCampus.Api.Common.Authentication;
using SmartCampus.Api.Common.Responses;
using SmartCampus.Application.Features.StreamRelay;
using SmartCampus.Application.Features.StreamRelay.Queries.GetStudentFallbackAccess;
using SmartCampus.Application.Features.StreamRelay.Queries.GetStudentStreamAccess;
using SmartCampus.Application.Features.StudentTour.Commands.CastStudentVote;
using SmartCampus.Application.Features.StudentTour.Queries.GetStudentRobotPosition;
using SmartCampus.Application.Features.StudentTour.Queries.GetStudentTourMap;
using SmartCampus.Application.Features.StudentTour.Queries.GetStudentTourView;
using SmartCampus.Application.Features.Tours.Voting;

namespace SmartCampus.Api.Controllers;

/// <summary>Route and progress for the invited Student page (docs/architecture.md §3.2.3). Student session cookie only.</summary>
[ApiController]
[Route("api/student/tours/{tourId:guid}")]
public sealed class StudentTourController(ISender sender, IConfiguration configuration) : ControllerBase
{
    [HttpGet("view")]
    public async Task<ActionResult<BaseResponse<StudentTourView>>> View(Guid tourId, CancellationToken ct)
    {
        StudentSessionCookie.EnsureAllowedOrigin(Request, configuration);
        var view = await sender.Send(new GetStudentTourViewQuery(tourId, Request.Cookies[StudentSessionCookie.Name(tourId)]), ct);
        Response.Headers.CacheControl = "no-store";
        return Ok(new BaseResponse<StudentTourView> { Success = true, Message = "OK", Data = view });
    }

    /// <summary>ADR-0091: the Tour's robot position for the Viewer Twin; null data unless the Tour is RUNNING with a pose.</summary>
    [HttpGet("robot-position")]
    public async Task<ActionResult<BaseResponse<StudentRobotPosition?>>> RobotPosition(Guid tourId, CancellationToken ct)
    {
        StudentSessionCookie.EnsureAllowedOrigin(Request, configuration);
        var position = await sender.Send(new GetStudentRobotPositionQuery(tourId, Request.Cookies[StudentSessionCookie.Name(tourId)]), ct);
        Response.Headers.CacheControl = "no-store";
        return Ok(new BaseResponse<StudentRobotPosition?> { Success = true, Message = "OK", Data = position });
    }

    /// <summary>
    /// ADR-0099: the scanned PGM image of the Tour's map version for the Viewer 2D map. A package never changes, so the
    /// image is cached privately for a day under the package hash and revalidated with If-None-Match.
    /// </summary>
    [HttpGet("map")]
    public async Task<IActionResult> Map(Guid tourId, CancellationToken ct)
    {
        StudentSessionCookie.EnsureAllowedOrigin(Request, configuration);
        var image = await sender.Send(new GetStudentTourMapQuery(tourId, Request.Cookies[StudentSessionCookie.Name(tourId)]), ct);
        var etag = $"\"{image.Sha256}\"";
        Response.Headers.CacheControl = "private, max-age=86400, immutable";
        Response.Headers.ETag = etag;
        Response.Headers.Vary = "Accept-Encoding";
        if (Request.Headers.IfNoneMatch.SelectMany(value => (value ?? "").Split(','))
                .Any(tag => tag.Trim() == etag || tag.Trim() == "*"))
            return StatusCode(StatusCodes.Status304NotModified);
        if (!AcceptsGzip(Request.Headers.AcceptEncoding)) return File(image.Pgm, PgmMediaType);

        // A scanned map is mostly one grey value, so gzip shrinks it many times; the API has no compression middleware.
        using var compressed = new MemoryStream();
        await using (var gzip = new GZipStream(compressed, CompressionLevel.Fastest, leaveOpen: true))
            await gzip.WriteAsync(image.Pgm, ct);
        Response.Headers.ContentEncoding = "gzip";
        return File(compressed.ToArray(), PgmMediaType);
    }

    private const string PgmMediaType = "image/x-portable-graymap";

    /// <summary>True when an <c>Accept-Encoding</c> entry names gzip without <c>q=0</c>.</summary>
    public static bool AcceptsGzip(IEnumerable<string?> acceptEncoding) =>
        acceptEncoding.SelectMany(value => (value ?? "").Split(','))
            .Select(entry => entry.Split(';', StringSplitOptions.TrimEntries))
            .Any(parts => parts[0].Equals("gzip", StringComparison.OrdinalIgnoreCase)
                && !parts.Skip(1).Any(parameter => parameter.StartsWith("q=", StringComparison.OrdinalIgnoreCase)
                    && double.TryParse(parameter[2..], System.Globalization.NumberStyles.Float,
                        System.Globalization.CultureInfo.InvariantCulture, out var q) && q <= 0));

    public sealed record VoteRequest(Guid StopVisitId, Guid StopId);

    /// <summary>ADR-0065: the Viewer's vote for the next POI, one per roster row per ballot; returns the ballot.</summary>
    [HttpPut("vote")]
    public async Task<ActionResult<BaseResponse<TourBallotView>>> Vote(Guid tourId, VoteRequest request, CancellationToken ct)
    {
        StudentSessionCookie.EnsureAllowedOrigin(Request, configuration);
        var ballot = await sender.Send(new CastStudentVoteCommand(tourId, Request.Cookies[StudentSessionCookie.Name(tourId)],
            request.StopVisitId, request.StopId), ct);
        Response.Headers.CacheControl = "no-store";
        return Ok(new BaseResponse<TourBallotView> { Success = true, Message = "OK", Data = ballot });
    }

    /// <summary>ADR-0055: the relay URL and a short-lived token for this session; the page asks again before it expires.</summary>
    [HttpGet("stream-access")]
    public async Task<ActionResult<BaseResponse<StreamAccess>>> StreamAccess(Guid tourId, CancellationToken ct)
    {
        StudentSessionCookie.EnsureAllowedOrigin(Request, configuration);
        var access = await sender.Send(new GetStudentStreamAccessQuery(tourId, Request.Cookies[StudentSessionCookie.Name(tourId)]), ct);
        Response.Headers.CacheControl = "no-store";
        return Ok(new BaseResponse<StreamAccess> { Success = true, Message = "OK", Data = access });
    }

    /// <summary>ADR-0063: the relay URL and a short-lived token for the Tour's fallback video, while the Tour runs.</summary>
    [HttpGet("fallback-access")]
    public async Task<ActionResult<BaseResponse<StreamAccess>>> FallbackAccess(Guid tourId, CancellationToken ct)
    {
        StudentSessionCookie.EnsureAllowedOrigin(Request, configuration);
        var access = await sender.Send(new GetStudentFallbackAccessQuery(tourId, Request.Cookies[StudentSessionCookie.Name(tourId)]), ct);
        Response.Headers.CacheControl = "no-store";
        return Ok(new BaseResponse<StreamAccess> { Success = true, Message = "OK", Data = access });
    }
}
