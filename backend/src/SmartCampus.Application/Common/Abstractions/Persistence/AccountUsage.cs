using SmartCampus.Application.Common.Models;
using SmartCampus.Application.Features.Accounts.Queries.GetAccounts;
using SmartCampus.Application.Features.Accounts.Queries.GetAccounts.Dtos;
using SmartCampus.Domain.Entities;

namespace SmartCampus.Application.Common.Abstractions.Persistence;

/// <summary>One thing that still depends on an account: a Tour it operates, or a live registration it represents.</summary>
public sealed record AccountUsage(bool IsOperator, string TourName, DateTimeOffset ScheduledStartAt, string? GroupName, bool IsRunning = false);
