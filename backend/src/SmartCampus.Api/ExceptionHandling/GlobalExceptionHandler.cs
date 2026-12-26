using System.Diagnostics;
using FluentValidation;
using Microsoft.AspNetCore.Diagnostics;
using SmartCampus.Api.Common.Responses;
using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Application.Common.Exceptions;
using SmartCampus.Application.Features.MapPoi.Common;
using SmartCampus.Application.Features.MapPoi.MapModels;
using SmartCampus.Application.Features.MapPoi.PoiCheckRuns;
using SmartCampus.Application.Features.Tours.Execution;
using SmartCampus.Domain.Exceptions;

namespace SmartCampus.Api.ExceptionHandling;

public sealed class GlobalExceptionHandler(
    ILogger<GlobalExceptionHandler> logger,
    IDatabaseErrorClassifier? dbErrorClassifier = null) : IExceptionHandler
{
    public async ValueTask<bool> TryHandleAsync(
        HttpContext httpContext,
        Exception exception,
        CancellationToken cancellationToken)
    {
        var effectiveException = dbErrorClassifier?.TryTranslateUniqueViolation(exception) ?? exception;
        var (statusCode, message, errors) = effectiveException switch
        {
            ValidationException validationException when UnprocessableFailure(validationException) is { } failure => (
                StatusCodes.Status422UnprocessableEntity,
                failure.ErrorMessage,
                (object?)new { code = failure.ErrorCode }),
            ValidationException validationException when BadRequestFailure(validationException) is { } failure => (
                StatusCodes.Status400BadRequest,
                failure.ErrorMessage,
                (object?)new { code = failure.ErrorCode }),
            ValidationException validationException => (
                StatusCodes.Status400BadRequest,
                "One or more validation errors occurred.",
                CreateValidationErrors(validationException)),
            DomainException domainException => (
                StatusCodes.Status400BadRequest,
                domainException.Message,
                null),
            UnauthorizedException unauthorizedException => (
                StatusCodes.Status401Unauthorized,
                unauthorizedException.Message,
                null),
            ForbiddenException forbiddenException => (
                StatusCodes.Status403Forbidden,
                forbiddenException.Message,
                forbiddenException.Code is null ? null : (object?)new { code = forbiddenException.Code }),
            NotFoundException notFoundException => (
                StatusCodes.Status404NotFound,
                notFoundException.Message,
                notFoundException.Code is null ? null : (object?)new { code = notFoundException.Code }),
            ConflictException { Checks: not null } conflictException => (
                StatusCodes.Status409Conflict,
                conflictException.Message,
                (object?)new
                {
                    code = conflictException.Code,
                    checks = conflictException.Checks.Select(c => new { id = c.Id, passed = c.Passed, source = c.Source, detail = c.Detail }),
                    blockedBy = conflictException.BlockedBy ?? []
                }),
            ConflictException { Blockers: not null } conflictException => (
                StatusCodes.Status409Conflict,
                conflictException.Message,
                (object?)new
                {
                    code = conflictException.Code,
                    blockers = conflictException.Blockers.Select(b => new { code = b.Code, message = b.Message })
                }),
            ConflictException { Code: TourOperatorPresencePolicy.StillConnected, FieldErrors: not null } conflictException => (
                StatusCodes.Status409Conflict,
                conflictException.Message,
                (object?)new
                {
                    code = conflictException.Code,
                    operatorLastSeenAt = conflictException.FieldErrors["operatorLastSeenAt"],
                    allowedAt = conflictException.FieldErrors["allowedAt"]
                }),
            ConflictException conflictException => (
                StatusCodes.Status409Conflict,
                conflictException.Message,
                conflictException.Code == "CONFLICT" && conflictException.FieldErrors is null
                    ? null
                    : (object?)new
                    {
                        code = conflictException.Code,
                        fields = conflictException.FieldErrors
                    }),
            TooManyRequestsException tooMany => (
                StatusCodes.Status429TooManyRequests,
                tooMany.Message,
                (object?)new { code = tooMany.Code }),
            ServiceUnavailableException unavailable => (
                StatusCodes.Status503ServiceUnavailable,
                unavailable.Message,
                (object?)new { code = unavailable.Code }),
            GatewayTimeoutException timeout => (
                StatusCodes.Status504GatewayTimeout,
                timeout.Message,
                (object?)new { code = timeout.Code }),
            _ => (
                StatusCodes.Status500InternalServerError,
                "An unexpected error occurred.",
                null)
        };

        string? responseTraceId = null;
        if (statusCode == StatusCodes.Status500InternalServerError)
        {
            responseTraceId = Activity.Current?.TraceId.ToString() ?? httpContext.TraceIdentifier;
            httpContext.Response.Headers["X-Trace-Id"] = responseTraceId;
            logger.LogError(
                "Request {TraceId} failed with {ExceptionType}; SQL error {SqlNumber}.",
                responseTraceId,
                exception.GetType().FullName,
                dbErrorClassifier?.GetProviderErrorNumber(exception));
        }

        httpContext.Response.StatusCode = statusCode;

        var response = new BaseResponse<object?>
        {
            Success = false,
            Message = message,
            Data = null,
            Errors = errors,
            // A ValidationException thrown with only a message (no field failure) would otherwise lose it.
            Detail = exception is ValidationException { Errors: var failures } && !failures.Any() &&
                     !string.IsNullOrWhiteSpace(exception.Message) ? exception.Message : null,
            TraceId = responseTraceId
        };

        await httpContext.Response.WriteAsJsonAsync(response, cancellationToken);

        return true;
    }

    private static FluentValidation.Results.ValidationFailure? UnprocessableFailure(ValidationException exception) =>
        exception.Errors.FirstOrDefault(failure =>
            failure.ErrorCode is MapPoiErrorCodes.CameraPresetInvalid or MapPoiErrorCodes.PoseClearanceInsufficient
                or MapPoiErrorCodes.PoiTooCloseToExisting or Application.Features.Mapping.MappingErrorCodes.PackageInvalid
                or MapModelCodes.LandmarksInvalid or MapModelCodes.UrlInvalid);

    /// <summary>ADR-0079: a missing narration on POI create is a 400 the web can recognise by its code; so is a POI check
    /// confirmed PASS without its on-site photo (ADR-0095, update 2026-12-10).</summary>
    private static FluentValidation.Results.ValidationFailure? BadRequestFailure(ValidationException exception) =>
        exception.Errors.FirstOrDefault(failure => failure.ErrorCode is MapPoiErrorCodes.NarrationRequired
            or PoiCheckRunCodes.PhotoRequired
            or Application.Features.Mapping.MappingErrorCodes.PreviewInvalid);

    private static IReadOnlyDictionary<string, string[]> CreateValidationErrors(
        ValidationException exception)
    {
        return exception.Errors
            .GroupBy(failure => failure.PropertyName)
            .ToDictionary(
                group => group.Key,
                group => group
                    .Select(failure => failure.ErrorMessage)
                    .Distinct()
                    .ToArray());
    }
}
