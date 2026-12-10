using Microsoft.EntityFrameworkCore;
using SmartCampus.Application.Common.Abstractions.Authentication;
using SmartCampus.Application.Common.Authentication;
using SmartCampus.Domain.Entities;
using SmartCampus.Infrastructure.Persistence;

namespace SmartCampus.Infrastructure.Authentication.Seeding;

public enum InitialAdminSeedResult
{
    Created,
    Skipped
}
