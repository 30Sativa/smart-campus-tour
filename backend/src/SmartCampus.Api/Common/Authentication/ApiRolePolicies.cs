using SmartCampus.Application.Common.Authentication;

namespace SmartCampus.Api.Common.Authentication;

/// <summary>Centralized multi-role policy strings for ASP.NET Core <c>[Authorize(Roles = ...)]</c>.</summary>
internal static class ApiRolePolicies
{
    public const string StaffAndTechnical = ApplicationRoles.Staff + "," + ApplicationRoles.TechnicalStaff;
    public const string TechnicalAndAdmin = ApplicationRoles.TechnicalStaff + "," + ApplicationRoles.Admin;
    public const string RobotListRoles = ApplicationRoles.TechnicalStaff + "," + ApplicationRoles.Admin + "," + ApplicationRoles.Staff;
    public const string StaffAndRepresentative = ApplicationRoles.Staff + "," + ApplicationRoles.Representative;
}
