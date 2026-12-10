using FluentValidation;
using MediatR;
using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Application.Common.Exceptions;
using SmartCampus.Application.Features.Routes;

namespace SmartCampus.Application.Features.MapPoi;

public sealed class PreviewPoiImportQueryValidator : AbstractValidator<PreviewPoiImportQuery>
{
    public PreviewPoiImportQueryValidator()
    {
        RuleFor(query => query.Request.MapVersionId).NotEmpty();
        RuleFor(query => query.Request.RobotCode).NotEmpty().MaximumLength(100);
    }
}
