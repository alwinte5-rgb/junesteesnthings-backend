# Team Celebrations: live player controls

The host game room remains the large Google Meet presentation surface. Staff open a separate mobile-friendly JTees game controller while staying on Meet. No Google Meet API, third-party game subscription, COS dependency or Wise integration is required.

## Player flow
- Existing authenticated staff enter a private event from their own JTees staff dashboard; owner selects which staff can join. Display a join code for convenience, not as a substitute for authenticated membership.
- Show current round, question, timer, personal points, and submitted/locked status. The host's answer key and administrative controls are never sent to players.
- Trivia and emoji: each player submits a text answer or chooses an option; submissions are hidden from other players until reveal. One accepted answer per player/question, with the host resolving ambiguity.
- Scavenger hunt: tap Found it! and show the item on Meet; host validates and awards points. No camera or photo upload required.
- Funny questions: submit a short response; host reveals responses together, awards optional points. Allow skipping.
- Bonus: players pick a mystery gift or request their spin; host closes the round, server randomly resolves the outcome once, and all screens show the same result. Keep any cash award within the host's remaining budget.
- Show final points, prize amount owed and celebratory graphics. No participant can issue or mark a Wise payout.

## Backend integration (proposed, not implemented)
Use existing JTees staff-session authorization, server-side role checks and event membership. All event creation/configuration, round advancement, reveal, score corrections, prize records and event closure require owner authorization. Players may read only their assigned event and submit only as themselves. Reuse existing database conventions; do not alter employee productivity, payroll, customers, checkout or COS. Keep celebration records separate.

Persistent entities: events (theme, title, schedule, status, owner, budget cents, revision); members (staff ID, event ID); rounds/prompts (ordered items, answer keys hidden before reveal); submissions (unique event/prompt/member ID, server-received timestamp, bounded input); score changes and prize ledger (integer cents, unique idempotency keys, event scoped). New Year's, Christmas and other themes must use the same engine. No fixed player names.

Proposed API operations: list assigned events; owner create/configure/start/advance/reveal/close; fetch role-filtered current state; submit answer or found-it/bonus choice; owner adjudicate and record/undo prize; owner export unpaid Wise totals. Prefer authenticated short polling at 1–2 second intervals for this small team; include monotonic revision, server deadlines, and a reconnect state. Avoid extra runtime dependencies. Server enforces round deadline, idempotency, authorization and transactional prize cap. Do not trust browser clock, points, participant ID, random prize outcome or amount from participant. Protect mutations using existing CSRF rules. No store for personalized responses. Never send credentials to browser or integrate with Wise.

## Acceptance checks before shipping
- Owner, two independent authenticated staff browsers, and unauthorized browser: only assigned staff can join; staff cannot advance rounds, change budgets, view unrevealed answer keys, impersonate each other or award prizes.
- Both players see new prompt and timer; answer remains private; duplicate/late submissions reject; refresh and reconnect recover state; host reveal reaches both players and scores match.
- Two simultaneous awards cannot exceed budget; replay of a bonus request cannot award twice. No money moves. Export sums recorded unpaid awards once per recipient.
- Responsive phone controls, desktop Meet sharing, keyboard operation, reduced-motion preference, optional sound, no leaking staff/admin data to public static paths. Test actual runtime, access boundaries and existing staff/customer regression suite before deploying.
- Provide clear status for connection failure and offline mode. The current HTML host prototype is local only; do not represent it as a connected game room.

Repository AGENTS.md restricts API/server/schema changes. This document is the implementation handoff; protected routes, persistence, live syncing and staff portal integration require separately authorized backend work.