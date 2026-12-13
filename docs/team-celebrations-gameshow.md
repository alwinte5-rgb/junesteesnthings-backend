# The Holiday Takeover — game show format (proposed)

A reusable 60-minute event for staff, starting with the Christmas edition. JTees brand red/black/white/cream remain constant, with seasonal illustration, sound (opt-in), game-specific stage art, motion respecting reduced-motion preferences and large controls on phone. Google Meet handles conversation only; the JTees host stage and private player controllers synchronize through the proposed authenticated celebration backend.

## Game economics

No entry fee, personal money, payroll deductions, or deposits. Virtual prize-bank balances are provisional allocations of an owner-funded event prize pool, finalized once when the show closes; never touch wages or 13th-month pay. Default cap $25 USD, configurable before starting. For a $25 show reserve $5 for Lightning Lock-In, $6 for Closest Wins, $6 for Mystery Vault, $4 for Head-to-Head Heist, $4 for Final Showdown. Scale integer-cent round allocations deterministically for other caps, assigning rounding remainder to finale. Unawarded funds carry to finale or remain unpaid if nobody qualifies. No negative balances, no prize allocation above unclaimed pool, no extra money for repeat actions. No external transfers: export final award totals for manual Wise payment. Optional $2 consolation floor per participant, if enabled before start, is carved out of the total cap first and cannot be stolen; default off. Never present a speculative award as paid.

Steals move existing provisional funds from one player's bank to another, not from the owner. Limit to $2 (or configured cap scaled to budget) per successful steal and one earned steal attempt per player per event; require a skill-based challenge win, no arbitrary targeting by host. Each player can earn one shield, consumed only on a successful blocked steal. Shielded player keeps their funds; thief retains existing funds, attempt consumed. Steal is bounded by target balance, never touches protected consolation. For two players target is the other player; support larger groups with eligible target selection and avoid repeated targeting. Make all rules visible up front and allow a no-steal event variant. Players can decline a challenge without losing funds.

## Run of show

| Minute | Stage | Mechanics / new cash allocation at $25 |
|---|---|---|
| 0–5 | Opening credits | Choose avatar/team name, practice buzzers, explain prize pool and protection; $0 |
| 5–15 | Lightning Lock-In | Five timed multiple-choice holiday/pop culture questions, $1 each. Correct players split that question's amount if both correct; no latency race for cash. |
| 15–25 | Closest Wins | Three simultaneous private numerical estimates, $2 per question for closest absolute error. Tie split. Use verifiable facts or host-generated visual count puzzles, not invented survey/price claims. |
| 25–37 | Mystery Vault | Four selectable illustrated presents: two cash prizes ($2 and $4), one shield, one steal token. Alternate selection, each picks two, contents hidden until selected; assigned once server-side. Allow a skill challenge to earn missing token/shield in next round without raising cap. |
| 37–47 | Head-to-Head Heist | Two skill duels (word scramble, visual memory, or spot the difference), $2 fresh award each. Duel winner can spend their available steal token for up to $2 from the other bank; shield may block. No extra cash when stealing. |
| 47–55 | Final Showdown | Two secret written/visual puzzles, $2 each plus previously unclaimed funds. Each player submits privately; correct responses split or closest answer wins per stated rule. A final earned steal attempt if unused and challenge won; no wagering or loss of personal funds. |
| 55–60 | Winner's podium | Freeze banks, final cash and scores, confetti, optional screenshot and copy unpaid Wise payout totals. Owner confirms finalization once. |

For split awards, distribute cents evenly and assign an indivisible cent using a disclosed deterministic rotating order. Score bragging rights separately from bank; a skill round can award points even when cash reserve is empty. For incorrect or absent responses leave allocation unclaimed. For >2 players support scaled prompt counts and rotating picks, equal access and no guarantee of payout unless protected floor enabled. Do not advertise an unverified live connection.

## Game content library

Lightning: holiday pop culture, music/movie titles (no copyrighted audio), Filipino and American traditions, general knowledge. Answer reveal shows explanation; avoid questions that depend on cultural familiarity only. Closest Wins: count ornaments in an illustration, estimate seconds in a day, count letters across a holiday word list; numeric input and absolute-distance reveal. Visual Memory: display illustrated tray of items for 12 seconds then conceal and ask which item was missing or changed; synchronized deadlines; no answer leaked to controller. Word Scramble: original holiday words with difficulty tiers. Spot the Difference: two original illustrations with one changed object; select regions or multiple-choice labels. Mystery Vault: pick unopened numbered gift, server resolves once and broadcasts reveal. Include funny creative-response and scavenger-hunt alternatives for future events, with host adjudication and no physical rushing.

## Presentation and personal controller

Host: event lobby, illustrated entrance, full-screen stage per round, question progress, response count without answers, live vaults and power-up icons, adjudication, dramatic reveal, prize conservation bar, round timer, final podium. Separate host-only settings/payout desk. No cluttered dashboard in audience mode.

Player: authenticated event join, avatar, personal bank and shield/token state, large answer controls or numeric/text input, submitted/locked/waiting feedback, selectable gifts, duel and steal/defend choice, final total. No access to hidden answer keys, other players' private answers, future box contents, host controls or payout credentials. Show reconnect and deadline states. Support phones while Meet runs on desktop.

Server must own random box allocation, event membership, timers, eligibility, answer evaluation, transfer and prize conservation, idempotency, sequence/revision and finalization. Use existing JTees auth, no new dependencies unless approved. All prize allocation and transfer transactions serialize within event. Audit logical award/transfer entries, never auto-send Wise. On refresh recover current state. Replayed submissions, gift claims, steals and finalization must not duplicate rewards. Validate every input. Keep independent of employee performance/payroll, COS and customer systems.

## Verification required

Unit tests: round allocations exactly sum to cap; zero budget; rounding; all-correct tie; all-wrong carry; steal with low/zero balance; blocked steal consumes shield and attempt; repeated token fails; prize conservation after every event; protected floor cannot be stolen; no negative balance; finalized bank immutable; two concurrent claims or awards cannot overrun pool. Integration tests: two authenticated browsers, unauthorized/other staff denial, hidden answers/box contents inaccessible, duplicate/late actions rejected, reconnection, synchronized reveal, export equals final banks, no money moved. Browser checks: phone controller, Meet share stage, accessibility, reduced motion and muted default. User to approve API/database work separately per AGENTS.md. This is a game-design specification, not a completed multiplayer feature.