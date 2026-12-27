using FluentValidation;

namespace SmartCampus.Application.Features.MapPoi.Queries.PreviewPoiImport;

public sealed class PreviewPoiImportQueryValidator : AbstractValidator<PreviewPoiImportQuery>
{
    public PreviewPoiImportQueryValidator()
    {
        RuleFor(query => query.Request.MapVersionId).NotEmpty();
        RuleFor(query => query.Request.RobotCode).NotEmpty().MaximumLength(100);
    }
}
