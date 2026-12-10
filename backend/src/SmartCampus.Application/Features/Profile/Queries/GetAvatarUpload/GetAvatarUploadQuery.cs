using MediatR;
using SmartCampus.Application.Common.Abstractions.Authentication;
using SmartCampus.Application.Common.Abstractions.Messaging;
using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Application.Common.Exceptions;
using SmartCampus.Application.Features.FallbackVideo;

namespace SmartCampus.Application.Features.Profile.Queries.GetAvatarUpload;

/// <summary>The subject always comes from the token; the public ID is under that account's own folder.</summary>
public sealed record GetAvatarUploadQuery(Guid UserId) : IQuery<AvatarUploadTicket>, IAccountTransactionRequest;
