using System.IdentityModel.Tokens.Jwt;
using System.Net;
using System.Security.Claims;
using System.Text;
using Microsoft.IdentityModel.Tokens;
using SmartCampus.Api.Hubs;

namespace SmartCampus.IntegrationTests;

public sealed class RepresentativeToursHubTests
{
    [Fact]
    public async Task RepresentativeHub_AcceptsOnlyRepresentativeJwt_AndKeepsOperationsStaffOnly()
    {
        const string unusedDatabase = "Server=127.0.0.1,1;Database=Unused;User ID=unused;Password=unused;TrustServerCertificate=true;Connect Timeout=1";
        await using var host = await PoiManagementEndpointTests.ApiHost.StartForDatabaseAsync(unusedDatabase);
        var negotiate = RepresentativeToursHub.Path + "/negotiate?negotiateVersion=1";
        using (var anonymous = await host.Client.PostAsync(negotiate, null))
            Assert.Equal(HttpStatusCode.Unauthorized, anonymous.StatusCode);
        foreach (var role in new[] { "Representative", "Staff", "Admin", "TechnicalStaff" })
        {
            var token = IssueToken(role);
            using var response = await host.Client.PostAsync(negotiate + "&access_token=" + Uri.EscapeDataString(token), null);
            Assert.Equal(role == "Representative" ? HttpStatusCode.OK : HttpStatusCode.Forbidden, response.StatusCode);
        }
        using var operations = await host.Client.PostAsync(
            "/hubs/operations/negotiate?negotiateVersion=1&access_token=" + Uri.EscapeDataString(IssueToken("Representative")), null);
        Assert.Equal(HttpStatusCode.Forbidden, operations.StatusCode);
    }

    private static string IssueToken(string role)
    {
        var token = new JwtSecurityToken(
            issuer: "SmartCampus.Api", audience: "SmartCampus.Web",
            claims: [new Claim(JwtRegisteredClaimNames.Sub, Guid.NewGuid().ToString("D")), new Claim("role", role)],
            notBefore: DateTime.UtcNow.AddSeconds(-1), expires: DateTime.UtcNow.AddMinutes(5),
            signingCredentials: new SigningCredentials(
                new SymmetricSecurityKey(Encoding.UTF8.GetBytes(InitialAdminSeederTests.TestJwtSigningKey)),
                SecurityAlgorithms.HmacSha256));
        return new JwtSecurityTokenHandler().WriteToken(token);
    }
}
