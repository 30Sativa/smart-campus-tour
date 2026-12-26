using System.IO.Compression;
using System.Reflection;
using MediatR;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using Microsoft.Extensions.Configuration;
using SmartCampus.Api.Controllers;
using SmartCampus.Application.Features.StudentTour.Queries.GetStudentTourMap;

namespace SmartCampus.IntegrationTests;

/// <summary>ADR-0099: the Viewer map image is cached privately under the package hash, revalidated and gzip-encoded.</summary>
public sealed class StudentTourMapControllerTests
{
    private static readonly byte[] Pgm = [80, 53, 10, 50, 32, 49, 10, 50, 53, 53, 10, 254, 0];
    private const string Sha = "ab12";

    private static StudentTourController Controller(Action<HttpRequest>? arrange = null)
    {
        var sender = DispatchProxy.Create<ISender, FixedMapSender>();
        ((FixedMapSender)(object)sender).Image = new StudentTourMapImage(Pgm, Sha);
        var context = new DefaultHttpContext();
        arrange?.Invoke(context.Request);
        return new StudentTourController(sender, new ConfigurationBuilder().Build())
        {
            ControllerContext = new ControllerContext { HttpContext = context },
        };
    }

    [Fact]
    public async Task Map_SendsThePgm_WithItsHashAsETag_CachedPrivately()
    {
        var controller = Controller();

        var result = Assert.IsType<FileContentResult>(await controller.Map(Guid.NewGuid(), CancellationToken.None));

        Assert.Equal("image/x-portable-graymap", result.ContentType);
        Assert.Equal(Pgm, result.FileContents);
        Assert.Equal("\"ab12\"", controller.Response.Headers.ETag.ToString());
        Assert.Equal("private, max-age=86400, immutable", controller.Response.Headers.CacheControl.ToString());
        Assert.Equal("Accept-Encoding", controller.Response.Headers.Vary.ToString());
        Assert.Empty(controller.Response.Headers.ContentEncoding.ToString());
    }

    [Theory]
    [InlineData("\"ab12\"")]
    [InlineData("\"old\", \"ab12\"")]
    [InlineData("*")]
    public async Task Map_WithAMatchingIfNoneMatch_IsNotModified(string ifNoneMatch)
    {
        var controller = Controller(request => request.Headers.IfNoneMatch = ifNoneMatch);

        var result = Assert.IsType<StatusCodeResult>(await controller.Map(Guid.NewGuid(), CancellationToken.None));

        Assert.Equal(StatusCodes.Status304NotModified, result.StatusCode);
        Assert.Equal("\"ab12\"", controller.Response.Headers.ETag.ToString());
    }

    [Fact]
    public async Task Map_WithAnOldETag_SendsTheImageAgain()
    {
        var controller = Controller(request => request.Headers.IfNoneMatch = "\"old\"");

        Assert.IsType<FileContentResult>(await controller.Map(Guid.NewGuid(), CancellationToken.None));
    }

    [Fact]
    public async Task Map_ForABrowserThatAcceptsGzip_IsGzipEncoded()
    {
        var controller = Controller(request => request.Headers.AcceptEncoding = "gzip, deflate, br");

        var result = Assert.IsType<FileContentResult>(await controller.Map(Guid.NewGuid(), CancellationToken.None));

        Assert.Equal("gzip", controller.Response.Headers.ContentEncoding.ToString());
        using var gzip = new GZipStream(new MemoryStream(result.FileContents), CompressionMode.Decompress);
        using var plain = new MemoryStream();
        await gzip.CopyToAsync(plain);
        Assert.Equal(Pgm, plain.ToArray());
    }

    [Theory]
    [InlineData("gzip", true)]
    [InlineData("br;q=1.0, GZIP;q=0.5", true)]
    [InlineData("gzip;q=0", false)]
    [InlineData("gzip; q=0.000", false)]
    [InlineData("deflate, br", false)]
    [InlineData("", false)]
    public void AcceptsGzip_ReadsTheAcceptEncodingList(string header, bool expected) =>
        Assert.Equal(expected, StudentTourController.AcceptsGzip([header]));
}

public class FixedMapSender : DispatchProxy
{
    public StudentTourMapImage Image { get; set; } = null!;

    protected override object? Invoke(MethodInfo? targetMethod, object?[]? args)
    {
        if (targetMethod?.Name != nameof(ISender.Send) || args is not [GetStudentTourMapQuery, CancellationToken])
            throw new NotSupportedException($"Unexpected sender call: {targetMethod?.Name}.");
        return Task.FromResult(Image);
    }
}
