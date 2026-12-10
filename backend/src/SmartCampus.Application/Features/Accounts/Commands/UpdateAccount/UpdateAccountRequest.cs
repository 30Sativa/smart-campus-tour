using System.Text.Json.Serialization;
using FluentValidation;
using MediatR;
using SmartCampus.Application.Common.Abstractions.Authentication;
using SmartCampus.Application.Common.Abstractions.Messaging;
using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Application.Common.Authentication;
using SmartCampus.Application.Common.Exceptions;
using SmartCampus.Application.Features.Profile;
using SmartCampus.Domain.Entities;

namespace SmartCampus.Application.Features.Accounts.Commands.UpdateAccount;

/// <summary>
/// Admin edit of a managed account. Only FullName is editable: Username is the login identity,
/// and roles stay fixed after creation because role-owned data (registrations, assigned Tours)
/// is keyed to them. Admin accounts are never managed through this API.
/// </summary>
[JsonUnmappedMemberHandling(JsonUnmappedMemberHandling.Disallow)]
public sealed record UpdateAccountRequest(string FullName);
