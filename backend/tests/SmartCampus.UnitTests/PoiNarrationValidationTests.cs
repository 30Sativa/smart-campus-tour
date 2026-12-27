using SmartCampus.Application.Features.MapPoi.Commands.ApprovePoiNarration;
using SmartCampus.Application.Features.MapPoi.Commands.CreatePoiProposal;
using SmartCampus.Application.Features.MapPoi.Commands.DiscardPoiNarration;
using SmartCampus.Application.Features.MapPoi.Commands.SavePoiNarrationDraft;
using SmartCampus.Application.Features.MapPoi.Common;
using SmartCampus.Application.Features.MapPoi.Models;

namespace SmartCampus.UnitTests;

/// <summary>ADR-0060: narration is validated on its own draft request; POI proposals no longer carry it.</summary>
public sealed class PoiNarrationValidationTests
{
    private static SavePoiNarrationDraftCommand Command(string narration = "Giới thiệu địa điểm.", string? video = null,
        Guid? requestId = null) =>
        new(Guid.NewGuid(), Guid.NewGuid(), new SavePoiNarrationDraftRequest(requestId ?? Guid.NewGuid(), null, narration, video));

    [Fact]
    public void Narration_is_required_and_bounded_to_4000_characters()
    {
        var validator = new SavePoiNarrationDraftCommandValidator();
        Assert.True(validator.Validate(Command(new string('x', 4000))).IsValid);
        Assert.True(validator.Validate(Command("  " + new string('x', 4000) + "  ")).IsValid);
        Assert.False(validator.Validate(Command(null!)).IsValid);
        Assert.False(validator.Validate(Command("  ")).IsValid);
        Assert.False(validator.Validate(Command(new string('x', 4001))).IsValid);
    }

    // A POI narration no longer has a fallback video (group H): the field is still accepted for older clients but
    // ignored, so no value of it can make a draft invalid. The handler stores NULL (PoiNarrationApprovalSqlTests).
    [Theory]
    [InlineData(null)]
    [InlineData("https://example.test/video")]
    [InlineData("http://example.test/video")]
    [InlineData("file:///tmp/video")]
    public void Fallback_video_is_ignored_by_validation(string? video) =>
        Assert.True(new SavePoiNarrationDraftCommandValidator().Validate(Command(video: video)).IsValid);

    [Fact]
    public void Draft_needs_a_request_id_and_state_changes_need_a_version()
    {
        Assert.False(new SavePoiNarrationDraftCommandValidator().Validate(Command(requestId: Guid.Empty)).IsValid);
        var approve = new ApprovePoiNarrationCommandValidator().Validate(
            new ApprovePoiNarrationCommand(Guid.NewGuid(), Guid.NewGuid(), 0, new(Guid.Empty, "")));
        Assert.Equal(3, approve.Errors.Count);
        var discard = new DiscardPoiNarrationCommandValidator().Validate(
            new DiscardPoiNarrationCommand(Guid.NewGuid(), Guid.NewGuid(), 0, new(Guid.Empty, "")));
        Assert.Equal(3, discard.Errors.Count);
    }

    // ADR-0079 replaces "a POI proposal is valid without narration" (ADR-0060): the form's POI carries its first draft.
    private static CreatePoiProposalCommand Create(PoiNarrationDraft? narration) => new(Guid.NewGuid(), new CreatePoiProposalRequest(
        Guid.NewGuid(), new PoiProposalDraft(Guid.NewGuid(), "Library", "Entrance", null, 1m, 2m, 0m, "FRONT"), narration));

    [Fact]
    public void A_poi_proposal_with_narration_is_valid() =>
        Assert.True(new CreatePoiProposalCommandValidator().Validate(Create(PoiTestNarration.Draft)).IsValid);

    [Theory]
    [InlineData(null)]
    [InlineData("")]
    [InlineData("   ")]
    public void A_poi_proposal_without_narration_is_refused_with_its_code(string? text)
    {
        var result = new CreatePoiProposalCommandValidator().Validate(Create(text is null ? null : new(text)));
        var failure = Assert.Single(result.Errors);
        Assert.Equal(MapPoiErrorCodes.NarrationRequired, failure.ErrorCode);
        Assert.Equal("Cần viết thuyết minh để tạo POI.", failure.ErrorMessage);
    }

    [Fact]
    public void A_poi_proposal_narration_follows_the_draft_text_rules()
    {
        Assert.True(new CreatePoiProposalCommandValidator().Validate(Create(new(new string('a', 4000)))).IsValid);
        var tooLong = new CreatePoiProposalCommandValidator().Validate(Create(new(new string('a', 4001))));
        Assert.Equal("Nội dung thuyết minh là bắt buộc và không quá 4000 ký tự.", Assert.Single(tooLong.Errors).ErrorMessage);
        // The fallback video is ignored here as on the draft command.
        Assert.True(new CreatePoiProposalCommandValidator().Validate(Create(new("Nội dung.", "http://not-https.test"))).IsValid);
    }
}
