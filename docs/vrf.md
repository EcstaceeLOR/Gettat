# MagicBlock VRF status

The Mingle callback program is deployed to Solana devnet, but the production match coordinator is not yet wired to request draws or persist callback evidence. The live match service must not present group calls as verifiable until that integration is enabled.

A new devnet deployment authority was generated for this project. Its public address is `EPFjB4Vvif8gtJuqndubzmpecRiezBoVnTAKwmSbStdA`. The private key is stored only in the ignored local `.secrets/mingle-devnet-authority.json` file; it must be backed up before this Cloud workspace is retired. The user funded it with devnet SOL. The Mingle callback program keypair is stored in the ignored `.secrets/mingle-vrf-program.json` file, with program address `GrURURAtwz5kiHBiuXCrTTwsur7SizsZGNLW7okhUsBB`. Back up both keypairs securely.

The callback program builds successfully to SBF using Agave CLI 4.4.2 and platform-tools 1.57. It is deployed on devnet as `GrURURAtwz5kiHBiuXCrTTwsur7SizsZGNLW7okhUsBB`, with program data account `CrNsHaAwHN5nKLmPMqFUh4FESo2PkNP6qsW6w6JgawTB`, upgrade authority `EPFjB4Vvif8gtJuqndubzmpecRiezBoVnTAKwmSbStdA`, and deployment signature `4b7EbHu12v5Hu2TEFj7BUxkD4Hs1Up69FDn5fEpZ9XM6ML3MbxmNar1tTDbT8BapPb5ZYRkk2T3VC88jTRMnkEmt`. The deployment was verified against a devnet RPC after the public endpoint rate-limited the initial attempt.

The planned flow is:

1. The authoritative match coordinator determines sorted feasible group sizes from the roster.
2. A Mingle-owned on-chain callback program requests randomness from the MagicBlock queue.
3. MagicBlock verifies and returns the VRF callback.
4. After room selections close, the coordinator submits the frozen request hash to the callback program and requests the round's lottery randomness.
5. The coordinator persists both requests, callback transactions, proof references, randomness, frozen hash, and selected size.

The code must validate the group call against the eligible candidates and reject arbitrary client-provided numbers. The value in `MAGICBLOCK_VRF_PROGRAM_ID` identifies the MagicBlock VRF program; it is not proof that Mingle's callback program has been deployed.

Before enabling the production request flow, connect the live match coordinator to this deployed callback program and confirm its callback accounts against the current MagicBlock SDK documentation. The repository still needs that coordinator integration and persisted callback evidence.
