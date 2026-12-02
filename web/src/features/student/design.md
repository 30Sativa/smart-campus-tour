# Student Tour workspace

The 2026-11-05 user request synchronizes the invited Student experience with
the approved Representative workspace. Use the existing forest/lime palette,
Be Vietnam Pro, 1240px capped container, 24px gaps, 14px panel radius and 8px
control radius. `tokens.css` imports the Representative palette and maps it to
Student roles. Dark mode follows the existing theme store.

Keep the compact top bar, matching card surfaces and restrained status colours.
The live screen leads with a full-width journey above the video and its controls,
then the current stop summary. Current, completed and future stops have labelled
states. A single sibling panel contains narration, AI and route tabs.
Tabs stay mounted to preserve questions and conversations. At small widths the
panels stack and controls remain reachable. The journey uses a metro schematic:
the summary names the stop count, current and next stop, progress and minutes
left; a curved line below connects numbered stations and the finish. Stations
show visited, current, next, skipped and locked states from the existing progress
projection. Clicking a station opens its description, status and declared dwell.
Long routes scroll inside the rail, which brings the current or next station
into view when it changes. On phones the next-stop summary wraps and minutes
are dropped. Full station names and states stay available to assistive technology,
with the current stop marked by `aria-current`. On voting Tours the schematic is
the route's stop catalog; it does not imply the visit order. Map capability gates
stay unchanged.

The ADR-0065 ballot is a card at the end of the guide conversation, not a block
of its own. The conversation scrolls to it when it opens, closes or is decided
and when the tab is shown; while another tab is shown, the guide tab carries a
vote mark. Its options are full-width rows at least 48px high. While the Tour plays the fallback video the server
marks the ballot paused: the options and counts stay visible but disabled, a
warning-toned line says why, and the guide tab drops its vote mark.

The follow-up revision adds restrained detail: a forest rule on the journey,
an active-stop marker, a labelled progress figure and a current-stop status tag.
Primary buttons lift slightly on hover and depress on press; secondary controls
change colour and compress on press. The selected tab background slides using
transform. Focus rings stay immediate and reduced-motion disables transitions.

Entry, session loading/error, waiting, live, completed and cancelled states use
the same system. The waiting room balances its countdown/session panel with
audio checks and stop previews. No new stock imagery or fabricated statistics.
The access-code screen pairs a campus discovery introduction and the existing
robot/campus poster with the invitation form. Three short feature labels explain
the existing robot, narration and AI experience. The form keeps its code field,
errors, retry and join behavior. Smaller screens stack the introduction and form.
The existing video poster remains a poster, and unavailable/degraded video keeps
its actual status and recovery controls. Map visibility remains capability-led.

Preserve all endpoints, handlers, cookie isolation, polling, invitation rules,
shared-screen privacy notices and real AI behavior. This change only presents
existing data and controls. Existing fallback status copy remains verbatim;
other copy changes only replace separator punctuation, shorten the audio-test
button and use a typographic ellipsis. The reduced-motion preference also applies
to chat scrolling, which stays inside the messages instead of moving the whole
page. Functional tests cover keyboard tabs and draft retention.
