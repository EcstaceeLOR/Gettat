# MagicBlock VRF status

Mingle does not yet use MagicBlock VRF in a live match. The source under [`programs/gettat-vrf/`](../programs/gettat-vrf/) is a development scaffold; the deployed match service does not request a VRF draw or persist callback evidence. Do not present group calls as random or verifiable until that flow is deployed and connected.

A new devnet deployment authority was generated for this project. Its public address is `EPFjB4Vvif8gtJuqndubzmpecRiezBoVnTAKwmSbStdA`. The private key is stored only in the ignored local `.secrets/mingle-devnet-authority.json` file; it must be backed up before this Cloud workspace is retired. The address currently has zero devnet SOL. The public devnet RPC returned `410` for `requestAirdrop` and directed requests to `https://faucet.solana.com`.

The planned flow is:

1. The authoritative match coordinator determines sorted feasible group sizes from the roster.
2. A Mingle-owned on-chain callback program requests randomness from the MagicBlock queue.
3. MagicBlock verifies and returns the VRF callback.
4. The coordinator persists the request, eligible sizes, callback transaction, proof, randomness, and selected size.

The code must validate the group call against the eligible candidates and reject arbitrary client-provided numbers. The value in `MAGICBLOCK_VRF_PROGRAM_ID` identifies the MagicBlock VRF program; it is not proof that Mingle's callback program has been deployed.

Before implementing the production request flow, deploy a Mingle-owned callback program with an IDL and confirm its callback accounts against the current MagicBlock SDK documentation. The repo currently lacks that deployed program and match coordinator.
