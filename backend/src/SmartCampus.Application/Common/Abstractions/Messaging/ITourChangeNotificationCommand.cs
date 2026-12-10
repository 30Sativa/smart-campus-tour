namespace SmartCampus.Application.Common.Abstractions.Messaging;

/// <summary>
/// Marker interface for commands whose successful completion notifies connected operations consoles
/// that Tour state changed (<see cref="Behaviors.TourChangeNotificationBehavior{TRequest, TResponse}"/>).
/// </summary>
public interface ITourChangeNotificationCommand;
