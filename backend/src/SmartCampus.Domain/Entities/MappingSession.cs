using System;

namespace SmartCampus.Domain.Entities;

public partial class MappingSession
{
    public Guid Id { get; set; }

    public Guid RobotId { get; set; }

    public string AreaKey { get; set; } = null!;

    public Guid StartedByUserId { get; set; }

    public Guid RequestId { get; set; }

    public DateTimeOffset StartedAt { get; set; }

    public DateTimeOffset? EndedAt { get; set; }

    public string State { get; set; } = null!;

    public string? EndReason { get; set; }

    public string? EndNote { get; set; }

    public Guid? ResultMapVersionId { get; set; }

    public Guid? StartCommandId { get; set; }

    public Guid? StopCommandId { get; set; }

    public DateTimeOffset? LastPreviewAt { get; set; }

    public DateTimeOffset? FirstPreviewAt { get; set; }

    public bool ReassignRobotAfterSave { get; set; }

    public Guid? ReplacedMapVersionId { get; set; }

    public byte[] RowVersion { get; set; } = null!;

    public virtual MapArea AreaKeyNavigation { get; set; } = null!;

    public virtual MapVersion? ResultMapVersion { get; set; }

    public virtual MapVersion? ReplacedMapVersion { get; set; }

    public virtual Robot Robot { get; set; } = null!;

    public virtual User StartedByUser { get; set; } = null!;

    public virtual RobotCommand? StartCommand { get; set; }

    public virtual RobotCommand? StopCommand { get; set; }
}
