# Results and proof surface

The results screen is the match's audit trail. It keeps two decisions visibly separate:

1. **Why the team won:** only complete Round 2 teams are ranked. The score is total shared trading-pair overlap divided by the number of teammate comparisons; completion time is the deterministic tie-breaker.
2. **How the pot was split:** after the winner is locked, each winner's equal-weight virtual lineup growth factor is calculated from the recorded start/end price snapshots. The pot share is `winner growth / sum of winner growth`, with integer base-unit dust assigned deterministically.

The screen exposes the winning team, shared pairs, overlap score, each growth factor, percentage share, and payout amount. Price evidence includes the snapshot source, capture time, and number of records. The two MagicBlock VRF calls include the eligible sizes, request/callback identifiers, proof identifiers, and devnet explorer links.

## Settlement states

The UI deliberately distinguishes four states:

- **Pending:** a score or transfer plan exists, but all payout/refund transfers are not confirmed.
- **Failed:** at least one transfer failed while settlement/refund was in progress. The UI does not claim the pot was paid.
- **Refunded:** the match was cancelled and every recorded refund transfer is confirmed.
- **Settled:** every recorded payout transfer is confirmed.

The current screen uses explicit devnet demo data and labels it **DEVNET TEST TOKENS · NOT REAL USDC**. It must not be changed to claim real-money payout until production mint, custody, oracle, and transaction links are configured and reviewed.

