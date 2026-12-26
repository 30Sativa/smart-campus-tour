using System.Reflection;
using MediatR;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using SmartCampus.Api.Controllers;
using SmartCampus.Application.Features.StudentTour.Queries.GetNarrationAudio;

namespace SmartCampus.IntegrationTests;

/// <summary>ADR-0081/0088: the narration-audio route sends the voice's own media type and is cached for a year.</summary>
public sealed class NarrationAudioControllerTests
{
    [Theory]
    [InlineData("audio/wav")]
    [InlineData("audio/mpeg")]
    public async Task Get_SendsTheFileWithTheVoicesMediaType_CachedForAYear(string mediaType)
    {
        var id = Guid.NewGuid();
        byte[] audio = [1, 2, 3, 4];
        var sender = DispatchProxy.Create<ISender, FixedAudioSender>();
        ((FixedAudioSender)(object)sender).File = new NarrationAudioFile(audio, mediaType);
        var controller = new NarrationAudioController(sender)
        {
            ControllerContext = new ControllerContext { HttpContext = new DefaultHttpContext() },
        };

        var result = Assert.IsType<FileContentResult>(await controller.Get(id, CancellationToken.None));

        Assert.Equal(mediaType, result.ContentType);
        Assert.Equal(audio, result.FileContents);
        Assert.True(result.EnableRangeProcessing);
        Assert.Equal("public, max-age=31536000, immutable", controller.Response.Headers.CacheControl.ToString());
        Assert.Equal(id, ((FixedAudioSender)(object)sender).Asked);
    }
}

public class FixedAudioSender : DispatchProxy
{
    public NarrationAudioFile File { get; set; } = null!;
    public Guid? Asked { get; private set; }

    protected override object? Invoke(MethodInfo? targetMethod, object?[]? args)
    {
        if (targetMethod?.Name != nameof(ISender.Send) || args is not [GetNarrationAudioQuery query, CancellationToken])
            throw new NotSupportedException($"Unexpected sender call: {targetMethod?.Name}.");
        Asked = query.NarrationRevisionId;
        return Task.FromResult(File);
    }
}
