namespace SmartCampus.Application.Common.Models;

/// <summary>Who did something and when, for "… bởi {tên} lúc {giờ}" lines; read-only display data.</summary>
public sealed record ActorStamp(Guid UserId, string Name, DateTimeOffset At);
