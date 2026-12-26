using MediatR;
using SmartCampus.Application.Common.Abstractions.Persistence;

namespace SmartCampus.Application.Features.PersonalDataRetention.Queries.ListToursDueForPersonalDataErasure;

public sealed class ListToursDueForPersonalDataErasureQueryHandler(IPersonalDataRetentionRepository repository,
    PersonalDataRetentionSettings settings, TimeProvider clock)
    : IRequestHandler<ListToursDueForPersonalDataErasureQuery, IReadOnlyList<Guid>>
{
    public const int BatchSize = 50;

    public Task<IReadOnlyList<Guid>> Handle(ListToursDueForPersonalDataErasureQuery query, CancellationToken ct) =>
        repository.ListToursDueAsync(clock.GetUtcNow().AddDays(-settings.RetentionDays), BatchSize, ct);
}
