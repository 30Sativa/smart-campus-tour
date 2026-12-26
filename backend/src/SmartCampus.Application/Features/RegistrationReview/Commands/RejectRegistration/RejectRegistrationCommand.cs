using MediatR;
using SmartCampus.Application.Common.Abstractions.Messaging;
using SmartCampus.Application.Features.RegistrationReview.Common;

namespace SmartCampus.Application.Features.RegistrationReview.Commands.RejectRegistration;

public sealed record RejectRegistrationCommand(Guid Id, Guid ActorUserId, ReviewRequest Request)
    : IRegistrationMutationCommand<Unit>;
