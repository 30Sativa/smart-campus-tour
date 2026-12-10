using FluentValidation;
using MediatR;
using SmartCampus.Application.Common.Abstractions.Messaging;
using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Application.Common.Models;

namespace SmartCampus.Application.Features.AuditLogs;

public sealed record AuditLogFilter(string? Action, string? Actor, DateTimeOffset? From, DateTimeOffset? To, int Page, int Size);
