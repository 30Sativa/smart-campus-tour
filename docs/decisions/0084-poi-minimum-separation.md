# ADR-0084: Two POIs on one map keep the route stop separation apart

Date: 2026-12-05
Status: Proposed 2026-12-05 by a team member; backend and web implemented; needs the owner's acceptance
Related: ADR-0040 (pose clearance), ADR-0061 (one stop per POI in a route), ADR-0062 (retire and reactivate a POI),
ADR-0038 (POIs imported from robot pose files), `docs/lich-tour-theo-ca.md` §2 (`Routes:MinStopSeparationMeters`)

## Context

The POI form draws a dashed circle of `Routes:MinStopSeparationMeters` (1.0 m) around every POI already on the map.
Clicking inside that circle still placed the new POI and only showed a yellow note; Save and Send for verification stayed
enabled. The server checked only the map cells around the pose (ADR-0040). Staff asked on 05/12/2026 why a POI could be
created inside the circle.

Two POIs closer than that distance are in practice the same spot for the robot (the Nav2 goal tolerance is a fraction of
a metre). They can never be consecutive stops of a route (`SaveRouteRevision`), they add a second technical check of the
same place, and the duplicate is only found during route authoring.

## Decision

1. **The rule.** A newly written POI position must be at least `Routes:MinStopSeparationMeters` (planar X/Y distance)
   from the current revision of every other POI on the same map version that is neither discarded (ADR-0051) nor retired
   (ADR-0062). Drafts and POIs waiting for their check count. There is no second setting: the circle the picker draws is
   the limit the server applies.
2. **When it is checked.** On POI create, on a revision that moves X/Y or changes the map version, on reactivating a
   retired POI, and per file in pose file preview and import (against the POIs on the map and against the other files of
   the same request). A revision that keeps its predecessor's map and X/Y, a same-pose resubmission and a verification
   record write no new position and are not checked, so POI pairs saved before this decision can still be edited.
3. **The refusal.** 422 with `errors.code = POI_TOO_CLOSE_TO_EXISTING` and the message
   `Điểm quá gần POI "<name>" (cách <d> m). Các POI trên cùng bản đồ phải cách nhau ít nhất <min> m.` naming the nearest
   such POI; import preview and import report the same code and message for the file and leave it unapplied.
4. **Concurrency.** Every writer already holds the map preparation lock (`LockMapPreparationStateAsync`) while it
   checks and saves; reactivation now takes it too. Two Staff placing points next to each other at the same moment
   therefore cannot both pass.
5. **Web.** The picker refuses a click inside another POI's circle with the same wording, and the form disables Save and
   Send while typed coordinates fall inside one. This is a UX copy of the server rule, not its owner.

## Consequences

- No schema change and no new configuration. Changing `Routes:MinStopSeparationMeters` changes both rules.
- Existing pairs closer than the distance are not migrated or flagged; moving either one must leave the circle.
- Replacing a retired POI with a new one at the same spot works; reactivating the retired one is then refused until the
  new one is retired or discarded.
