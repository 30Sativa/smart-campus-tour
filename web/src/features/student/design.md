# Student Tour workspace

The 2026-11-05 user request synchronizes the invited Student experience with
the approved Representative workspace. Use the existing forest/lime palette,
Be Vietnam Pro, 1240px capped container, 24px gaps, 14px panel radius and 8px
control radius. `tokens.css` imports the Representative palette and maps it to
Student roles. Dark mode follows the existing theme store.

Keep the compact top bar, matching card surfaces and restrained status colours.
The live screen follows the "Sân khấu" layout the owner chose on 2026-12-02.
The video and its controls lead; one current-stop card under it pairs the
status tag, stop title and description (left) with the journey (right): stop
count, progress figure and minutes left, a metro line with named stations and
the finish, then the next stop. Current, completed and future stops
have labelled states. A single sibling panel on the right contains narration,
AI, guide and route tabs, listed down the panel's left edge (84px column, 72px
tabs, the selected card sliding on transform). Tabs stay mounted to preserve
questions and conversations; arrow keys in either direction move between them.
From 600px to 959px the panel stacks under the card with its tabs along the top.
Below 600px the page header scrolls away, the video and a compact stop card
(status tag, count, next stop, percent and the metro stations) stay pinned at the top,
the tabs become a fixed bar along the bottom of the screen, and the AI and guide
chats are sized so their composer sits just above that bar. Full names and
status text of every stop remain in the DOM for assistive technology, with the
current stop marked by
`aria-current`. Map capability gates stay unchanged.

Stations open a native detail dialog with the stop description, status and
declared dwell. Long routes scroll inside the rail and reveal the current or
next station when it changes. Skipped and locked stops remain labelled. On
voting Tours the line is the route's stop catalog, not the order of actual visits.

The ADR-0065 ballot is a card at the end of the guide conversation, not a block
of its own. The conversation scrolls to it when it opens, closes or is decided
and when the tab is shown; while another tab is shown, the guide tab carries a
vote mark. Its options are full-width rows at least 48px high. While the Tour plays the fallback video the server
The ADR-0065 ballot is pinned at the top of the guide conversation, under the
panel heading, like a pinned message: a small "Đã ghim" label, then the card. It
does not scroll with the messages. The pinned area keeps its height and is
capped at the smaller of 40% of the viewport and 300px (30% and 200px under
960px, where the conversation keeps at least 96px); an open ballot with more
options scrolls inside it. While another tab is shown, the guide
tab carries a vote mark. Its options are full-width rows at least 44px high. While the Tour plays the fallback video the server
marks the ballot paused: the options and counts stay visible but disabled, a
warning-toned line says why, and the guide tab drops its vote mark.

The follow-up revision adds restrained detail: an active-stop marker, a labelled progress figure and a current-stop status tag.
Primary buttons lift slightly on hover and depress on press; secondary controls
change colour and compress on press. The selected tab background slides using
transform. Focus rings stay immediate and reduced-motion disables transitions.

Entry, session loading/error, waiting, live, completed and cancelled states use
the same system. The waiting room follows the "Sân khấu chờ" layout the owner
chose on 2026-12-02: the live page's frame, with the existing campus photo
(`/images/tours/campus-morning.webp`, darkened) where the robot's picture will
play, the countdown large in its centre and the guide's voice status in its
corner. The card under it holds the "Phòng chờ" tag, the heading, the Tour and
scheduled time, and the stops ahead (count, "Chưa xuất phát", one empty segment
per stop, the first stop). The side panel has "Chuẩn bị" (introduction, speaker
check, keep-open note), "Hướng dẫn viên" (unread mark), "Hỏi AI" and "Lộ trình"
(stop previews) tabs, kept apart from the live page's tab so a starting Tour
opens on its narration. On a phone the photo stays 16:9 at the top with a 40px
countdown and the tabs sit along the bottom. No fabricated statistics.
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
