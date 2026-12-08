using FluentValidation;
using MediatR;
using SmartCampus.Application.Common.Abstractions.Simulation;

namespace SmartCampus.Application.Features.Simulation;

public sealed class PublishPoseHandler(ISimulationPosePublisher publisher) : IRequestHandler<PublishPose>
{
    public Task Handle(PublishPose request, CancellationToken cancellationToken) =>
        publisher.PublishAsync(request.Pose, cancellationToken);
}
