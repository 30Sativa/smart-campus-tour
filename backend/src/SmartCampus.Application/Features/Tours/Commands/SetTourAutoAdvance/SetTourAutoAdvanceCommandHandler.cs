using MediatR;
using SmartCampus.Application.Common.Abstractions.Messaging;
using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Application.Common.Abstractions.Tours;
using SmartCampus.Application.Common.Exceptions;
using SmartCampus.Application.Features.FleetSync;
using SmartCampus.Application.Features.Registrations;
using SmartCampus.Application.Features.Routes;
using SmartCampus.Domain.Entities;

namespace SmartCampus.Application.Features.Tours.Commands.AutoAdvanceTour;

public sealed class SetTourAutoAdvanceCommandHandler(ITourManagementRepository repository, ITourAutoAdvanceStore store)
    : IRequestHandler<SetTourAutoAdvanceCommand, TourAutoAdvanceResult>
{
    public async Task<TourAutoAdvanceResult> Handle(SetTourAutoAdvanceCommand command, CancellationToken ct)
    {
        var tour = await repository.FindAsync(command.Id, ct) ?? throw new NotFoundException("Không tìm thấy Tour.");
        if (tour.OperatorUserId != command.Actor)
            throw new ForbiddenException("Chỉ người vận hành được giao cho Tour mới đổi được chế độ tự đi tiếp.");
        if (tour.State is not ("READY" or TourRuntime.Running))
            throw new ConflictException("Chỉ đổi được khi Tour đã chốt hoặc đang chạy.", "TOUR_STATE_INVALID");
        store.Set(tour.Id, command.Enabled);
        return new(tour.Id, command.Enabled);
    }
}
