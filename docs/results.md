# Match results

The Results route currently shows an empty state because the hosted service does not create matches or persist results yet. It must not display sample winners, payout records, VRF proof links, or settlement transactions.

When an authoritative match coordinator is connected, a result record should include:

- the two group calls and eligible sizes;
- completed and incomplete teams from each round;
- the second-round shared-pair score and tie-break details;
- the winner and player shares, if an external prize is distributed;
- VRF request and callback evidence, plus committed room-state transactions.

Mingle is free to enter. The result layer must not imply that players funded a prize pool or transferred the selected portfolio assets.
