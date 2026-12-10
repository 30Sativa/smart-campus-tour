using System.Text.Json.Serialization;
using FluentValidation;
using FluentValidation.Results;
using MediatR;
using SmartCampus.Application.Common.Abstractions.Authentication;
using SmartCampus.Application.Common.Abstractions.Messaging;
using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Application.Common.Exceptions;
using SmartCampus.Application.Features.FallbackVideo;
using SmartCampus.Domain.Entities;

namespace SmartCampus.Application.Features.Profile.Commands.SetMyAvatar;

/// <summary><c>avatarUrl</c>: the <c>storedUrl</c> of this account's own upload, or null to remove the picture.</summary>
[JsonUnmappedMemberHandling(JsonUnmappedMemberHandling.Disallow)]
public sealed record SetMyAvatarRequest(string? AvatarUrl);
