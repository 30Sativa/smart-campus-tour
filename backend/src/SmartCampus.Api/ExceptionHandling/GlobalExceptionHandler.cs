using System.Diagnostics;
using FluentValidation;
using Microsoft.AspNetCore.Diagnostics;
using SmartCampus.Api.Common.Responses;
using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Application.Common.Exceptions;
using SmartCampus.Application.Features.MapPoi;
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
                null),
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

        if (statusCode == StatusCodes.Status500InternalServerError)
        {
            logger.LogError(
                "Request {TraceId} failed with {ExceptionType}; SQL error {SqlNumber}.",
                Activity.Current?.TraceId.ToString() ?? httpContext.TraceIdentifier,
                exception.GetType().FullName,
                dbErrorClassifier?.GetProviderErrorNumber(exception));
        }

        httpContext.Response.StatusCode = statusCode;

        var response = new BaseResponse<object?>
        {
            Success = false,
            Message = message,
            Data = null,
            Errors = errors
        };

        await httpContext.Response.WriteAsJsonAsync(response, cancellationToken);

        return true;
    }

    private static FluentValidation.Results.ValidationFailure? UnprocessableFailure(ValidationException exception) =>
        exception.Errors.FirstOrDefault(failure =>
            failure.ErrorCode is MapPoiErrorCodes.CameraPresetInvalid or MapPoiErrorCodes.PoseClearanceInsufficient);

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
