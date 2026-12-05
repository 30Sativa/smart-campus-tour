using FluentValidation;
using FluentValidation.Results;
using MediatR;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using SmartCampus.Api.Common.Authentication;
using SmartCampus.Api.Common.Requests;
using SmartCampus.Api.Common.Responses;
using SmartCampus.Application.Common.Authentication;
using SmartCampus.Application.Features.Routes;
using SmartCampus.Application.Features.Tours;
using SmartCampus.Application.Features.Tours.Commands.AutoAdvanceTour;
using SmartCampus.Application.Features.Tours.Commands.CancelTour;
using SmartCampus.Application.Features.Tours.Commands.ChangeTourCapacity;
using SmartCampus.Application.Features.Tours.Commands.ChangeTourOperator;
using SmartCampus.Application.Features.Tours.Commands.CreateTour;
using SmartCampus.Application.Features.Tours.Commands.EndTourEarly;
using SmartCampus.Application.Features.Tours.Commands.MarkTourReady;
using SmartCampus.Application.Features.Tours.Commands.NextTourStop;
using SmartCampus.Application.Features.Tours.Commands.PauseTourLeg;
using SmartCampus.Application.Features.Tours.Commands.ReconcileRobotCommand;
using SmartCampus.Application.Features.Tours.Commands.ReopenTour;
using SmartCampus.Application.Features.Tours.Commands.RetryTourLeg;
using SmartCampus.Application.Features.Tours.Commands.SkipTourStop;
using SmartCampus.Application.Features.Tours.Commands.StartTour;
using SmartCampus.Application.Features.Tours.Commands.UpdateTour;
using SmartCampus.Application.Features.Tours.Queries.GetTour;
using SmartCampus.Application.Features.Tours.Queries.GetTours;
using SmartCampus.Application.Features.Tours.Queries.GetTourShifts;
using SmartCampus.Application.Features.Tours.Queries.GetTourSlots;
using SmartCampus.Application.Features.Tours.Queries.GetTourStartChecks;
using SmartCampus.Application.Features.Tours.Queries.ListTourRobots;

namespace SmartCampus.Api.Controllers;

[ApiController]
[Authorize(Roles = ApplicationRoles.Staff)]
[Route("api/staff/manage/tours")]
public sealed class StaffToursController(ISender sender) : ControllerBase
{
    [HttpGet]
    public async Task<IActionResult> List([FromQuery] CollectionQueryParameters parameters,
        [FromQuery] string? state, [FromQuery] DateTimeOffset? from, [FromQuery] DateTimeOffset? to, [FromQuery] string? phase,
        [FromQuery(Name = "operator")] string? operatorFilter, [FromQuery] bool needsReconcile, [FromQuery] bool readyBlockers, CancellationToken ct)
    {
        if (!string.IsNullOrWhiteSpace(parameters.Expand))
            throw new ValidationException([new ValidationFailure("Expand", "Tour expansion is not supported.")]);
        // Only the caller's own Tours: `operator=me`. Another account's id is not a filter this list offers.
        if (operatorFilter is not null && operatorFilter != "me")
            throw new ValidationException([new ValidationFailure("Operator", "operator chỉ nhận giá trị 'me'.")]);
        var page = await sender.Send(new GetToursQuery(new(parameters.Search,
            string.IsNullOrWhiteSpace(parameters.Sort) ? "scheduledStartAt" : parameters.Sort.Trim(),
            parameters.Page, parameters.Size, state, from, to, phase,
            OperatorUserId: operatorFilter is null ? null : User.GetRequiredUserId(),
            NeedsReconcile: needsReconcile, IncludeReadyBlockers: readyBlockers)), ct);
        return Ok(PagedResponse.Ok(page, "Tours retrieved."));
    }

    [HttpGet("operators")]
    public async Task<IActionResult> Operators(CancellationToken ct) =>
        Ok(BaseResponse.Ok(await sender.Send(new ListRouteTestParticipantsQuery(), ct), "Tour operators retrieved."));

    [HttpGet("robots")]
    public async Task<IActionResult> Robots([FromQuery] Guid routeRevisionId, CancellationToken ct) =>
        Ok(BaseResponse.Ok(await sender.Send(new ListTourRobotsQuery(routeRevisionId), ct), "Tour robots retrieved."));

    [HttpGet("slots")]
    public async Task<IActionResult> Slots([FromQuery] Guid routeRevisionId, [FromQuery] string robotCode,
        [FromQuery] DateOnly from, [FromQuery] DateOnly to, CancellationToken ct) =>
        Ok(BaseResponse.Ok(await sender.Send(new GetTourSlotsQuery(routeRevisionId, robotCode, from, to), ct), "Tour slots retrieved."));

    [HttpGet("shifts")]
    public async Task<IActionResult> Shifts([FromQuery] DateOnly from, [FromQuery] DateOnly to, CancellationToken ct) =>
        Ok(BaseResponse.Ok(await sender.Send(new GetTourShiftsQuery(from, to), ct), "Tour shifts retrieved."));

    [HttpGet("{id:guid}")]
    public async Task<IActionResult> Get(Guid id, CancellationToken ct) =>
        Ok(BaseResponse.Ok(await sender.Send(new GetTourQuery(id, User.GetRequiredUserId()), ct), "Tour retrieved."));

    [HttpPost]
    public async Task<IActionResult> Create([FromBody] CreateTourRequest request, CancellationToken ct) =>
        Success(await sender.Send(new CreateTourCommand(User.GetRequiredUserId(), request), ct), "Tour created SCHEDULED.");

    [HttpPut("{id:guid}")]
    public async Task<IActionResult> Update(Guid id, [FromBody] UpdateTourRequest request, CancellationToken ct) =>
        Success(await sender.Send(new UpdateTourCommand(id, User.GetRequiredUserId(), request), ct), "Tour updated.");

    [HttpPost("{id:guid}/capacity")]
    public async Task<IActionResult> ChangeCapacity(Guid id, [FromBody] ChangeTourCapacityRequest request, CancellationToken ct) =>
        Success(await sender.Send(new ChangeTourCapacityCommand(id, User.GetRequiredUserId(), request), ct), "Tour capacity changed.");

    [HttpPost("{id:guid}/operator")]
    public async Task<IActionResult> ChangeOperator(Guid id, [FromBody] ChangeTourOperatorRequest request, CancellationToken ct) =>
        Success(await sender.Send(new ChangeTourOperatorCommand(id, User.GetRequiredUserId(), request), ct), "Tour operator changed.");

    [HttpPost("{id:guid}/cancel")]
    public async Task<IActionResult> Cancel(Guid id, [FromBody] CancelTourRequest request, CancellationToken ct) =>
        Success(await sender.Send(new CancelTourCommand(id, User.GetRequiredUserId(), request), ct), "Tour cancelled before Start.");

    [HttpPost("{id:guid}/ready")]
    public async Task<IActionResult> MarkReady(Guid id, [FromBody] MarkTourReadyRequest request, CancellationToken ct) =>
        Success(await sender.Send(new MarkTourReadyCommand(id, User.GetRequiredUserId(), request), ct), "Tour marked READY.");

    [HttpPost("{id:guid}/reopen")]
    public async Task<IActionResult> Reopen(Guid id, [FromBody] ReopenTourRequest request, CancellationToken ct) =>
        Success(await sender.Send(new ReopenTourCommand(id, User.GetRequiredUserId(), request), ct), "Tour reopened to SCHEDULED.");

    [HttpGet("{id:guid}/start-checks")]
    public async Task<IActionResult> StartChecks(Guid id, [FromQuery] bool holdAtStart, CancellationToken ct) =>
        Ok(BaseResponse.Ok(await sender.Send(new GetTourStartChecksQuery(id, User.GetRequiredUserId(), holdAtStart), ct), "Tour start checks retrieved."));

    [HttpPost("{id:guid}/start")]
    public async Task<IActionResult> Start(Guid id, [FromBody] StartTourRequest request, CancellationToken ct) =>
        Success(await sender.Send(new StartTourCommand(id, User.GetRequiredUserId(), request), ct), "Tour started.");

    [HttpPost("{id:guid}/next")]
    public async Task<IActionResult> Next(Guid id, [FromBody] NextTourStopRequest request, CancellationToken ct) =>
        Success(await sender.Send(new NextTourStopCommand(id, User.GetRequiredUserId(), request), ct), "Tour moved on.");

    [HttpPost("{id:guid}/end-early")]
    public async Task<IActionResult> EndEarly(Guid id, [FromBody] EndTourEarlyRequest request, CancellationToken ct) =>
        Success(await sender.Send(new EndTourEarlyCommand(id, User.GetRequiredUserId(), request), ct), "Tour ended early.");

    [HttpPost("{id:guid}/retry-leg")]
    public async Task<IActionResult> RetryLeg(Guid id, [FromBody] RetryTourLegRequest request, CancellationToken ct) =>
        Success(await sender.Send(new RetryTourLegCommand(id, User.GetRequiredUserId(), request), ct), "Leg retried.");

    /// <summary>Stops the current leg and keeps the Tour; Retry resumes it with a new leg. Not an emergency stop.</summary>
    [HttpPost("{id:guid}/pause")]
    public async Task<IActionResult> Pause(Guid id, [FromBody] PauseTourLegRequest request, CancellationToken ct) =>
        Success(await sender.Send(new PauseTourLegCommand(id, User.GetRequiredUserId(), request), ct), "Leg pause requested.");

    /// <summary>Skips the POI the robot would go to next while it stands still.</summary>
    [HttpPost("{id:guid}/skip")]
    public async Task<IActionResult> Skip(Guid id, [FromBody] SkipTourStopRequest request, CancellationToken ct) =>
        Success(await sender.Send(new SkipTourStopCommand(id, User.GetRequiredUserId(), request), ct), "Stop skipped.");

    /// <summary>The Operator's switch: leave a POI by itself once its dwell ends. Off by default and after a restart.</summary>
    [HttpPut("{id:guid}/auto-advance")]
    [RequestSizeLimit(1024)]
    public async Task<ActionResult<BaseResponse<TourAutoAdvanceResult>>> SetAutoAdvance(Guid id, [FromBody] SetTourAutoAdvanceRequest request,
        CancellationToken ct) =>
        Ok(BaseResponse.Ok(await sender.Send(new SetTourAutoAdvanceCommand(id, User.GetRequiredUserId(), request.Enabled), ct), "Auto advance set."));

    [HttpPost("{id:guid}/commands/{commandId:guid}/reconcile")]
    public async Task<IActionResult> Reconcile(Guid id, Guid commandId, [FromBody] ReconcileRobotCommandRequest request, CancellationToken ct) =>
        Success(await sender.Send(new ReconcileRobotCommandCommand(id, commandId, User.GetRequiredUserId(), request), ct), "Command reconciled.");

    private OkObjectResult Success(TourMutationResult result, string message) =>
        Ok(BaseResponse.Ok(result, message));
}
