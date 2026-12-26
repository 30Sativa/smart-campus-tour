using SmartCampus.Application.Common.Abstractions.FleetSync;
using SmartCampus.Application.Features.RobotCredentials.Commands.ChangeRobotCredential;

namespace SmartCampus.UnitTests;

public sealed class PhysicalRobotCredentialCommandTests
{
    [Fact]
    public void CredentialCommandFromTheWebRequiresAPositiveConfigVersion()
    {
        var validator = new ChangeRobotCredentialCommandValidator();
        var valid = new ChangeRobotCredentialCommand("amr-01", Guid.NewGuid(), Guid.NewGuid(),
            1, null, RobotCredentialOperation.Issue);

        Assert.True(validator.Validate(valid).IsValid);
        // ADR-0104: the configuration version starts at 1, and the web must send the one it shows.
        Assert.Contains(validator.Validate(valid with { ExpectedConfigVersion = 0 }).Errors,
            failure => failure.PropertyName == nameof(valid.ExpectedConfigVersion));
        Assert.Contains(validator.Validate(valid with { ExpectedConfigVersion = null }).Errors,
            failure => failure.PropertyName == nameof(valid.ExpectedConfigVersion));
        // The on-machine CLI provisioner reads the version itself and may also leave it out.
        Assert.True(validator.Validate(valid with { ExpectedConfigVersion = null, ActorUserId = null, Source = "CLI" }).IsValid);
    }

    [Fact]
    public void RevocationRequiresReasonAndCredentialOperationsRequireARequestId()
    {
        var validator = new ChangeRobotCredentialCommandValidator();
        var revoke = new ChangeRobotCredentialCommand("amr-01", Guid.NewGuid(), Guid.NewGuid(),
            1, " ", RobotCredentialOperation.Revoke);

        Assert.Contains(validator.Validate(revoke).Errors, failure => failure.PropertyName == nameof(revoke.Reason));
        Assert.Contains(validator.Validate(revoke with { RequestId = Guid.Empty }).Errors,
            failure => failure.PropertyName == nameof(revoke.RequestId));
        Assert.True(validator.Validate(revoke with { Reason = "compromised" }).IsValid);
    }
}
