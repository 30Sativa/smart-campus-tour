using System.Reflection;
using Microsoft.AspNetCore.Authorization;
using SmartCampus.Api.Controllers;
using SmartCampus.Application.Common.Authentication;

namespace SmartCampus.IntegrationTests;

public sealed class MapPoiAuthorizationTests
{
    [Theory]
    [InlineData(typeof(MapVersionsController), nameof(MapVersionsController.UploadMap), ApplicationRoles.TechnicalStaff)]
    [InlineData(typeof(MapVersionsController), nameof(MapVersionsController.RecordDeployment), ApplicationRoles.TechnicalStaff)]
    [InlineData(typeof(MapVersionsController), nameof(MapVersionsController.ListDeploymentChecks), ApplicationRoles.TechnicalStaff)]
    [InlineData(typeof(PoiProposalsController), nameof(PoiProposalsController.VerificationQueue), ApplicationRoles.TechnicalStaff)]
    [InlineData(typeof(PoiProposalsController), nameof(PoiProposalsController.RecordVerification), ApplicationRoles.TechnicalStaff)]
    [InlineData(typeof(PoiImportsController), nameof(PoiImportsController.PreviewPoiImport), ApplicationRoles.TechnicalStaff)]
    [InlineData(typeof(PoiImportsController), nameof(PoiImportsController.ImportPois), ApplicationRoles.TechnicalStaff)]
    [InlineData(typeof(PhysicalRobotsController), nameof(PhysicalRobotsController.DeactivateRobot), ApplicationRoles.TechnicalStaff)]
    [InlineData(typeof(PhysicalRobotsController), nameof(PhysicalRobotsController.ActivateRobot), ApplicationRoles.TechnicalStaff)]
    [InlineData(typeof(PhysicalRobotsController), nameof(PhysicalRobotsController.ListRobotAffectedTours), ApplicationRoles.TechnicalStaff)]
    [InlineData(typeof(PhysicalRobotsController), nameof(PhysicalRobotsController.RegisterPhysicalRobot), ApplicationRoles.TechnicalStaff)]
    [InlineData(typeof(PhysicalRobotsController), nameof(PhysicalRobotsController.RenamePhysicalRobot), ApplicationRoles.TechnicalStaff)]
    [InlineData(typeof(PoiProposalsController), nameof(PoiProposalsController.CreateProposal), ApplicationRoles.Staff)]
    [InlineData(typeof(PoiProposalsController), nameof(PoiProposalsController.ReviseProposal), ApplicationRoles.Staff)]
    [InlineData(typeof(PoiProposalsController), nameof(PoiProposalsController.SubmitProposal), ApplicationRoles.Staff)]
    public void MutationsHaveServerEnforcedSingleRolePolicy(Type controllerType, string methodName, string allowedRole)
    {
        var method = controllerType.GetMethod(methodName, BindingFlags.Instance | BindingFlags.Public)!;
        var policy = method.GetCustomAttribute<AuthorizeAttribute>();
        Assert.NotNull(policy);
        Assert.Equal(allowedRole, policy!.Roles);
        Assert.DoesNotContain(ApplicationRoles.Admin, policy.Roles, StringComparison.Ordinal);
    }

    [Fact]
    public void SharedReadEndpointsAllowOnlyStaffAndTechnicalStaff()
    {
        var endpoints = new (Type Controller, string Method)[]
        {
            (typeof(MapVersionsController), nameof(MapVersionsController.ListMaps)),
            (typeof(MapVersionsController), nameof(MapVersionsController.GetMap)),
            (typeof(MapVersionsController), nameof(MapVersionsController.DownloadMap)),
            (typeof(PoiProposalsController), nameof(PoiProposalsController.ListProposals)),
            (typeof(PoiProposalsController), nameof(PoiProposalsController.GetProposal)),
            (typeof(PoiProposalsController), nameof(PoiProposalsController.GetProposalHistory)),
        };

        foreach (var (controller, name) in endpoints)
        {
            var method = controller.GetMethod(name, BindingFlags.Instance | BindingFlags.Public)!;
            var roles = method.GetCustomAttribute<AuthorizeAttribute>()?.Roles;
            Assert.Equal("Staff,TechnicalStaff", roles);
            Assert.DoesNotContain(ApplicationRoles.Admin, roles, StringComparison.Ordinal);
        }
    }
}
