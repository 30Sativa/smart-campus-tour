# ADR-0079: A POI made with the form is created with its narration

Date: 2026-12-01
Status: accepted by the team (decision of 01/12/2026); backend implemented, web in a follow-up PR
Partially supersedes: ADR-0060 (the part "a POI can exist without a narration"; narration "only written after the POI is saved")
Related: ADR-0038 (POIs imported from robot pose files), ADR-0076 (narration length against dwell)

## Context

Under ADR-0060 narration is its own versioned content, written only once the POI exists. The create form ("Tạo điểm
tham quan") had the tabs "Thông tin điểm" and "Camera" and a small line "Thêm thuyết minh sau khi tạo POI". After saving,
the page opened on the position tab and Staff had to find the "Thuyết minh" tab by themselves. Staff asked on 01/12/2026
why the narration tab had "disappeared" from the create form, and POIs were left with no narration at all: a route cannot
use them (`POI_NARRATION_NOT_APPROVED`) and nothing on the list showed the work was missing until route authoring.

On 01/12/2026 the team decided:

- Staff creating a POI with the form writes its narration in that form;
- the POI and its first narration draft are saved together;
- no POI made by hand exists without a narration.

## Decision

### 1. Create carries the first narration draft (B1)

`POST /api/staff/poi-proposals` takes `narration: { narrationText, fallbackVideoUrl? }` beside `draft`.

- `narrationText` follows the narration draft rules (`PoiNarrationRules.AddTextRules`): trimmed, 1–4000 characters.
  `fallbackVideoUrl` is accepted and ignored, as on the draft endpoint since 16/11/2026 (the Tour has its own fallback
  video).
- Missing or blank narration is 400 with `errors.code = POI_NARRATION_REQUIRED` and the message
  "Cần viết thuyết minh để tạo POI." Nothing is written.
- In the same transaction as the proposal and revision 1 the handler adds narration version 1 in state `DRAFT`, created
  and last edited by the creator (the same builder as `PUT .../narrations/draft` when no draft exists), and the audit
  row `POI_NARRATION_DRAFT_CREATED` beside `POI_PROPOSAL_CREATED`. One `SaveChanges`: a failure leaves neither.
- The request hash now includes the narration text. Repeating the same `requestId` and content returns the POI already
  created and adds no second draft; the same `requestId` with another narration is 409 `IDEMPOTENCY_CONFLICT`.
- The response is the usual proposal view, whose `narration.draft` already names version 1.

### 2. The only narration of a POI cannot be discarded (B2)

`POST /api/staff/poi-proposals/{id}/narrations/{n}/discard` on a draft of a POI that has no `APPROVED` version is 409
`NARRATION_LAST_VERSION`, "POI cần có thuyết minh. Sửa bản nháp này thay vì bỏ." With an approved version, discarding
the draft works as before: it drops one change and the approved version stays in use.

### Unchanged from ADR-0060

Narration keeps its own versions (draft → approved → superseded, or discarded); a Staff other than the last editor
approves; editing narration creates no POI revision and needs no new technical check; a route still accepts only POIs
with approved narration (`POI_NARRATION_NOT_APPROVED`); submitting a POI for verification does not check narration.

### Exception: POIs imported from pose files

`ImportPoiFilesCommand` (ADR-0038) is not affected. An imported POI has not even got a name yet; Staff adds the name and
narration afterwards as today ("Cần bổ sung nội dung thuyết minh"). Such a POI can therefore still exist without a
narration until Staff writes one.

## Consequences

- No schema change. POIs created before this decision may still have no narration; they are not migrated.
- The web create form gets a "Thuyết minh" tab and cannot save without it; the narration panel hides "Bỏ bản nháp" for
  a POI with no approved version.
- Out of the repository, the team updates the Google Docs SRS (POI narration rule, use case "Tạo POI"), the WF-A
  activity diagram (step "Tạo POI" includes writing the narration) and the workflow A presentation tab.
