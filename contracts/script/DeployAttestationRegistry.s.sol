// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Script, console} from "forge-std/Script.sol";
import {AttestationRegistry} from "../src/AttestationRegistry.sol";

/// @notice Deploy the AttestationRegistry for public enclave image verification.
///         Uses the same governance + guardian as MPCVaultPolicy.
///
///         Run:
///           source .env.mainnet
///           forge script script/DeployAttestationRegistry.s.sol --rpc-url $RPC_URL --broadcast --verify
contract DeployAttestationRegistryScript is Script {
    function run() external {
        uint256 deployerKey = vm.envUint("DEPLOYER_PRIVATE_KEY");
        address governance = vm.envAddress("GOVERNANCE");
        address guardian = vm.envAddress("GUARDIAN");
        uint256 timelockDuration = vm.envOr("TIMELOCK_DURATION", uint256(48 hours));

        // Initial PCR values — set to zero until first enclave image is built
        // Once the enclave is built, submit an image update via governance
        bytes32 pcr0 = vm.envOr("ENCLAVE_PCR0", bytes32(0));
        bytes32 pcr1 = vm.envOr("ENCLAVE_PCR1", bytes32(0));
        bytes32 pcr2 = vm.envOr("ENCLAVE_PCR2", bytes32(0));

        console.log("========================================");
        console.log("  Attestation Registry Deployment");
        console.log("========================================");
        console.log("Governance:", governance);
        console.log("Guardian:  ", guardian);
        console.log("Timelock:  ", timelockDuration / 3600, "hours");

        vm.startBroadcast(deployerKey);

        AttestationRegistry registry = new AttestationRegistry();
        registry.initialize(governance, guardian, timelockDuration, pcr0, pcr1, pcr2);

        vm.stopBroadcast();

        console.log("");
        console.log("Registry deployed:", address(registry));
        console.log("");
        console.log("Next steps:");
        console.log("1. Build enclave image, note PCR0/PCR1/PCR2 values");
        console.log("2. submitImageUpdate() with the PCR values (starts timelock)");
        console.log("3. Guardian reviews the enclave source code");
        console.log("4. finalizeImageUpdate() after timelock expires");
        console.log("5. MPC nodes verify against this registry before co-signing");
    }
}
