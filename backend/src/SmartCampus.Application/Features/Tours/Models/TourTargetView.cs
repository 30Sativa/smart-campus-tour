using SmartCampus.Application.Features.Routes.Models;

namespace SmartCampus.Application.Features.Tours.Models;

public sealed record TourTargetView(RouteTestParticipantView? Operator, TourReservationView? Reservation);
