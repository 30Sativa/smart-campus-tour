using FluentValidation;
using MediatR;
using SmartCampus.Application.Common.Abstractions.Messaging;
using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Application.Common.Exceptions;

namespace SmartCampus.Application.Features.TourEngagement.Queries;

public sealed class GetTourEngagementQueryHandler(ITourEngagementReader reader, TimeProvider clock)
    : IRequestHandler<GetTourEngagementQuery, TourEngagementView>
{
    public async Task<TourEngagementView> Handle(GetTourEngagementQuery query, CancellationToken ct) =>
        TourEngagementCalculator.Build(await reader.LoadAsync(query.TourId, ct) ?? throw new NotFoundException("Không tìm thấy Tour."),
            clock.GetUtcNow());
}
