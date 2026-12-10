using FluentValidation;
using MediatR;
using SmartCampus.Application.Common.Abstractions.Messaging;
using SmartCampus.Application.Common.Abstractions.Persistence;

namespace SmartCampus.Application.Features.StaffNotifications;

public sealed record ListStaffNotificationsQuery(int Size) : IQuery<IReadOnlyList<StaffNotification>>;
