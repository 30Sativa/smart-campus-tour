using MediatR;
using SmartCampus.Application.Common.Abstractions.Invitations;
using SmartCampus.Application.Common.Abstractions.Messaging;
using SmartCampus.Application.Common.Abstractions.Persistence;

namespace SmartCampus.Application.Features.Tours.Commands.DeliverRosterExpiryNotice;

public sealed record RosterExpiryNoticeFailure(Guid RegistrationId, string Status, string Code);
