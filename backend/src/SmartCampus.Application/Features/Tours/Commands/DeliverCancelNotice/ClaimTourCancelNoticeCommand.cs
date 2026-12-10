using MediatR;
using SmartCampus.Application.Common.Abstractions.Invitations;
using SmartCampus.Application.Common.Abstractions.Messaging;
using SmartCampus.Application.Common.Abstractions.Persistence;

namespace SmartCampus.Application.Features.Tours.Commands.DeliverCancelNotice;

public sealed record ClaimTourCancelNoticeCommand(Guid AttemptId, bool Interrupted) : IRegistrationMutationCommand<IReadOnlyList<TourCancelEmail>>;
