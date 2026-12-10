using System.Text.Json;
using SmartCampus.Domain.Entities;

namespace SmartCampus.Application.Features.Tours;

/// <summary>What one registration lost at T-24h: counts only, so the queue row holds no address or name.</summary>
public sealed record RosterExpiryNoticeItem(Guid RegistrationId, int ExpiredRows, int ExpiredEmailChanges);
