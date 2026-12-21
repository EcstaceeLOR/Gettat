# MagicBlock VRF status

Mingle does not yet use MagicBlock VRF in a live match. The source under [`programs/gettat-vrf/`](../programs/gettat-vrf/) is a development scaffold; the deployed match service does not request a VRF draw or persist callback evidence. Do not present group calls as random or verifiable until that flow is deployed and connected.

A new devnet deployment authority was generated for this project. Its public address is `EPFjB4Vvif8gtJuqndubzmpecRiezBoVnTAKwmSbStdA`. The private key is stored only in the ignored local `.secrets/mingle-devnet-authority.json` file; it must be backed up before this Cloud workspace is retired. The user funded it with devnet SOL. The Mingle callback program keypair is stored in the ignored `.secrets/mingle-vrf-program.json` file, with program address `GrURURAtwz5kiHBiuXCrTTwsur7SizsZGNLW7okhUsBB`. Back up both keypairs securely.

The callback program builds successfully to SBF using Agave CLI 4.4.2 and platform-tools 1.57. It restricts draw requests to the match authority, enforces round order and distinct group sizes, and has a second draw that records randomness against a frozen room-request hash. A successful build does not mean the program is deployed. The first devnet deployment attempt encountered public RPC rate limiting; verify the program account on devnet before enabling VRF requests in the match coordinator.

The planned flow is:

1. The authoritative match coordinator determines sorted feasible group sizes from the roster.
2. A Mingle-owned on-chain callback program requests randomness from the MagicBlock queue.
3. MagicBlock verifies and returns the VRF callback.
4. After room selections close, the coordinator submits the frozen request hash to the callback program and requests the round's lottery randomness.
5. The coordinator persists both requests, callback transactions, proof references, randomness, frozen hash, and selected size.

The code must validate the group call against the eligible candidates and reject arbitrary client-provided numbers. The value in `MAGICBLOCK_VRF_PROGRAM_ID` identifies the MagicBlock VRF program; it is not proof that Mingle's callback program has been deployed.

Before implementing the production request flow, deploy a Mingle-owned callback program with an IDL and confirm its callback accounts against the current MagicBlock SDK documentation. The repo currently lacks that deployed program and match coordinator.
