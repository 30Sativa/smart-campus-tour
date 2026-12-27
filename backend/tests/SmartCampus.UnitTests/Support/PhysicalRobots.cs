using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Domain.Entities;

namespace SmartCampus.UnitTests.Support;

/// <summary>The physical robots of a test, as a handler locks one or lists them to choose from.</summary>
internal static class PhysicalRobots
{
    public static IPhysicalRobotRepository Of(params Robot[] robots) => Of((IReadOnlyList<Robot>)robots);

    /// <summary>Reads <paramref name="robots"/> at each call, so a test may add to it later.</summary>
    public static IPhysicalRobotRepository Of(IReadOnlyList<Robot> robots) => Stub.Of<IPhysicalRobotRepository>((method, args) => method.Name switch
    {
        nameof(IPhysicalRobotRepository.LockPhysicalRobotAsync) => Task.FromResult(robots.SingleOrDefault(robot => robot.Id == (Guid)args[0]!)),
        nameof(IPhysicalRobotRepository.ListPhysicalRobotsWithNavStateAsync) => Task.FromResult<IReadOnlyList<Robot>>([.. robots]),
        _ => Stub.Nothing(method.ReturnType)
    });
}
