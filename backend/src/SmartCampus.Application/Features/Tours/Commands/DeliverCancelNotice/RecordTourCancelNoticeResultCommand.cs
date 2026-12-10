using MediatR;
using SmartCampus.Application.Common.Abstractions.Invitations;
using SmartCampus.Application.Common.Abstractions.Messaging;
using SmartCampus.Application.Common.Abstractions.Persistence;

namespace SmartCampus.Application.Features.Tours.Commands.DeliverCancelNotice;

public sealed record RecordTourCancelNoticeResultCommand(Guid AttemptId, int SentCount, IReadOnlyList<TourCancelNoticeFailure> Failures)
    : IRegistrationMutationCommand<Unit>;
