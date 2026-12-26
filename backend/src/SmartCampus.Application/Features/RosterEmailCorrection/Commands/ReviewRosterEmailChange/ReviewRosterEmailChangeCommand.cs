using MediatR;
using SmartCampus.Application.Common.Abstractions.Messaging;

namespace SmartCampus.Application.Features.RosterEmailCorrection.Commands.ReviewRosterEmailChange;

public sealed record ReviewRosterEmailChangeCommand(Guid EmailChangeRequestId, Guid StaffUserId,
    string Decision, ReviewRosterEmailChangeRequest Request) : IRegistrationMutationCommand<Unit>;
