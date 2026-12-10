namespace SmartCampus.Application.Features.Routes;

/// <summary>One recorded run on the path, oldest first; <c>Order</c> is the StopOrders driven, null when unknown.</summary>
public sealed record RouteCoverageRun(Guid Id, string ResultCode, IReadOnlyList<int>? Order);
