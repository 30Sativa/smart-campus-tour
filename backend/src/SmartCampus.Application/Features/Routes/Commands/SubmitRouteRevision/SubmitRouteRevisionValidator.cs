using System.Security.Cryptography;
using System.Text.Json;
using FluentValidation;
using MediatR;
using SmartCampus.Application.Common.Abstractions.Messaging;
using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Application.Common.Exceptions;
using SmartCampus.Application.Features.MapPoi;
using SmartCampus.Domain.Entities;

namespace SmartCampus.Application.Features.Routes;

public sealed class SubmitRouteRevisionValidator : AbstractValidator<SubmitRouteRevisionCommand>
{
    public SubmitRouteRevisionValidator()
    {
        RuleFor(c => c.RouteId).NotEmpty(); RuleFor(c => c.RevisionId).NotEmpty();
        RuleFor(c => c.Request.RequestId).NotEmpty(); RuleFor(c => c.Request.ExpectedCurrentRevision).GreaterThan(0);
    }
}
