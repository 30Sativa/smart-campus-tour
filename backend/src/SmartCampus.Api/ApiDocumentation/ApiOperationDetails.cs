using Microsoft.AspNetCore.Mvc.Controllers;
using Microsoft.AspNetCore.Mvc.Abstractions;

namespace SmartCampus.Api.ApiDocumentation;

internal sealed record ApiOperationDetails(string Tag, string Summary, string Description);
