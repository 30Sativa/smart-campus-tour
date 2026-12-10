using System.Security.Cryptography;
using SmartCampus.Application.Common.Models;
using System.Text.Json;
using FluentValidation;
using MediatR;
using SmartCampus.Application.Common.Abstractions.Messaging;
using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Application.Common.Exceptions;
using SmartCampus.Application.Features.MapPoi;
using SmartCampus.Domain.Entities;

namespace SmartCampus.Application.Features.Routes;

public sealed class RouteRevisionDraftValidator : AbstractValidator<SaveRouteRevisionCommand>
{
    public RouteRevisionDraftValidator(RouteRuleSettings rules)
    {
        RuleFor(c => c.Input.RequestId).NotEmpty();
        RuleFor(c => c.Input.ExpectedCurrentRevision).GreaterThanOrEqualTo(0);
        RuleFor(c => c.Input.Name).NotEmpty().MaximumLength(150);
        RuleFor(c => c.Input.Description).MaximumLength(1000);
        RuleFor(c => c.Input.MapVersionId).NotEmpty();
        RuleFor(c => c.Input.StartX).Must(Route.Coordinate);
        RuleFor(c => c.Input.StartY).Must(Route.Coordinate);
        RuleFor(c => c.Input.StartYaw).Must(Route.Heading);
        RuleFor(c => c.Input.EndMode).Must(value => value is "POSE" or "LAST_POI");
        RuleFor(c => c.Input.EndX).Must(value => !value.HasValue || Route.Coordinate(value.Value));
        RuleFor(c => c.Input.EndY).Must(value => !value.HasValue || Route.Coordinate(value.Value));
        RuleFor(c => c.Input.EndYaw).Must(value => !value.HasValue || Route.Heading(value.Value));
        RuleFor(c => c.Input.Stops).NotNull()
            .Must(stops => stops is not null && stops.Count >= rules.MinStops && stops.Count <= RouteRuleSettings.MaxStops)
            .WithMessage($"Tuyến cần từ {rules.MinStops} đến {RouteRuleSettings.MaxStops} điểm dừng.");
        RuleForEach(c => c.Input.Stops).ChildRules(stop =>
        {
            stop.RuleFor(s => s.PoiRevisionId).NotEmpty();
            stop.RuleFor(s => s.DwellSeconds).InclusiveBetween(RouteRuleSettings.MinDwellSeconds, RouteRuleSettings.MaxDwellSeconds)
                .WithMessage($"Thời gian dừng mỗi điểm phải từ {RouteRuleSettings.MinDwellSeconds} đến {RouteRuleSettings.MaxDwellSeconds} giây.");
            stop.RuleFor(s => s.HeadSteps).NotNull().Must(steps => steps is { Count: > 0 and <= 100 });
            stop.RuleForEach(s => s.HeadSteps).ChildRules(step =>
            {
                step.RuleFor(x => x.Preset).Must(v => v is "FRONT" or "LEFT" or "RIGHT");
                step.RuleFor(x => x.HoldSeconds).GreaterThan(0);
            });
        });
        RuleFor(c => c).Must(c => c.Input.Stops is not null && c.Input.Stops.All(s =>
            s.HeadSteps is not null && s.HeadSteps.Sum(h => (long)h.HoldSeconds) <= s.DwellSeconds))
            .WithMessage("Head-step holds must fit within the configured stop dwell.");
        RuleFor(c => c).Must(c => c.Input.Stops is not null &&
            c.Input.Stops.Select(s => s.PoiRevisionId).Distinct().Count() == c.Input.Stops.Count)
            .WithMessage("A POI revision may appear only once in a fixed route.");
        RuleFor(c => c).Must(c => c.Input.EndMode != "POSE" ||
            c.Input.EndX.HasValue && c.Input.EndY.HasValue && c.Input.EndYaw.HasValue)
            .WithMessage("POSE end mode requires end X, Y and yaw.");
        RuleFor(c => c).Must(c => c.Input.EndMode != "LAST_POI" ||
            !c.Input.EndX.HasValue && !c.Input.EndY.HasValue && !c.Input.EndYaw.HasValue)
            .WithMessage("LAST_POI end mode must not include an end pose.");
    }
}
