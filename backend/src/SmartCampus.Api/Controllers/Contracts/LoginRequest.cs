using MediatR;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.RateLimiting;
using SmartCampus.Api.Common.Authentication;
using SmartCampus.Api.Common.RateLimiting;
using SmartCampus.Application.Common.Exceptions;
using SmartCampus.Application.Features.Auth;
using SmartCampus.Application.Features.Auth.Commands.Login;
using SmartCampus.Application.Features.Auth.Commands.Logout;
using SmartCampus.Application.Features.Auth.Queries.Refresh;

namespace SmartCampus.Api.Controllers;

public sealed record LoginRequest(string Username, string Password);
