using SmartCampus.Application.Common.Abstractions.Messaging;

namespace SmartCampus.Application.Features.Tours.Commands.SetTourAutoAdvance;

public sealed record SetTourAutoAdvanceCommand(Guid Id, Guid Actor, bool Enabled) : ICommand<TourAutoAdvanceResult>, ITourChangeNotificationCommand;
