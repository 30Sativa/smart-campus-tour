using MediatR;
using SmartCampus.Application.Common.Abstractions.Authentication;
using SmartCampus.Application.Common.Abstractions.Messaging;
using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Application.Common.Exceptions;

namespace SmartCampus.Application.Features.Profile.Queries.GetMyProfile;

/// <summary>The subject always comes from the authenticated token, never from the request.</summary>
public sealed record GetMyProfileQuery(Guid UserId) : IQuery<AccountProfileResponse>, IAccountTransactionRequest;
