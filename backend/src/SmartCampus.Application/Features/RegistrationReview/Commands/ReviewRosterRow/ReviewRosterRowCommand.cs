using MediatR;
using SmartCampus.Application.Common.Abstractions.Messaging;

namespace SmartCampus.Application.Features.RegistrationReview.Commands.ReviewRosterRow;

public sealed record ReviewRosterRowCommand(Guid RegistrationId, Guid RowId, Guid ActorUserId,
    string Decision, ReviewRosterRowRequest Request) : IRegistrationMutationCommand<Unit>;
