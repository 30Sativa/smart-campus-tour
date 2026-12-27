namespace SmartCampus.Application.Common.Abstractions.Messaging;

/// <summary>
/// A POI command whose success changes what the Technical Staff POI lists show: Staff creating, submitting, revising,
/// discarding, retiring or reactivating a proposal, and a Technical Staff import or verification. After it commits,
/// the Technical consoles are told to re-read (<c>PoiQueueUpdated</c> on <c>/hubs/technical</c>).
/// <c>PoiQueueSignalTests</c> holds the list.
/// </summary>
public interface IPoiQueueCommand
{
}
