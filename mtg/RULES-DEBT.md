# Rules Debt — cards that are not yet completely rules-legal

Cardinal's MTG module is a RULES ENFORCEMENT engine: divergences from the
Comprehensive Rules are not allowed and are normally fixed before a card
ships (see the no-divergence policy, 2026-07-13). Any exception lives in
this ledger with the exact gap and the condition that unblocks it. An empty
ledger is the goal state; additions require an explicit user-approved
deferral.

Every entry must also carry a card-directory test asserting the CURRENT
(gapped) behavior where practical, so the gap is at least pinned and can't
silently widen.

| Card | Gap (CR reference) | Blocked on | Deferred by |
|------|--------------------|-----------|-------------|
| `academic_dispute` (Learn, CR 702.155) | "You may reveal a Lesson card you own from outside the game and put it into your hand" — the reveal arm is unavailable; only the discard-to-draw half is offered. Rules-correct *for a game with no registered sideboard* (CR 400.10b), but not the full printed ability. | The sideboard ("outside the game") zone — deferred to the premium MTG client. | User, 2026-07-13 |

Notes:
- Future Learn cards (and any wish-class card: Karn, the Great Creator,
  Fae of Wishes, …) inherit this entry — do NOT implement them with an
  approximated reveal arm; add them to this table instead.
- When the sideboard zone ships, delete the entries and implement the
  reveal arm strictly (reveal to ALL, Lesson subtype gate, owner's
  sideboard only).
