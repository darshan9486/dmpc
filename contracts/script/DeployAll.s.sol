// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Script, console} from "forge-std/Script.sol";
import {MPCVaultPolicy} from "../src/MPCVaultPolicy.sol";

/// @notice Deploys the MPCVaultPolicy and initializes it with the guardian model.
///         Run: forge script script/DeployAll.s.sol --rpc-url $RPC_URL --broadcast
contract DeployAll is Script {
    function run() external {
        uint256 deployerKey = vm.envUint("DEPLOYER_PRIVATE_KEY");
        address owner = vm.envAddress("GOVERNANCE");
        address guardian = vm.envAddress("GUARDIAN");
        uint256 maxTxValue = vm.envUint("MAX_TX_VALUE");
        uint256 dailyLimit = vm.envUint("DAILY_LIMIT");
        uint256 timelockDuration = vm.envOr("TIMELOCK_DURATION", uint256(48 hours));

        // Vault address can be set later via timelock
        address vaultAddress = vm.envOr("VAULT_ADDRESS", address(0));

        console.log("=== Deploying to Base Sepolia ===");
        console.log("Owner:           ", owner);
        console.log("Guardian:        ", guardian);
        console.log("Max Tx Value:    ", maxTxValue);
        console.log("Daily Limit:     ", dailyLimit);
        console.log("Timelock (sec):  ", timelockDuration);

        vm.startBroadcast(deployerKey);

        // 1. Deploy policy contract
        MPCVaultPolicy policy = new MPCVaultPolicy();
        console.log("Policy deployed:", address(policy));

        // 2. Initialize with empty initial approvals (add via timelock later)
        address[] memory protocols = new address[](0);
        bytes4[][] memory selectors = new bytes4[][](0);
        address[] memory tokens = new address[](0);

        policy.initialize(MPCVaultPolicy.InitParams({
            owner: owner,
            guardian: guardian,
            vaultAddress: vaultAddress,
            maxTxValue: maxTxValue,
            dailyLimit: dailyLimit,
            timelockDuration: timelockDuration,
            protocols: protocols,
            protocolSelectors: selectors,
            tokens: tokens
        }));
        console.log("Policy initialized");

        vm.stopBroadcast();

        console.log("");
        console.log("=== Deployment Summary ===");
        console.log("Policy Contract:", address(policy));
        console.log("Owner:          ", owner);
        console.log("Guardian:       ", guardian);
        console.log("");
        console.log("Next steps:");
        console.log("1. Owner submits protocol/function/token approvals via submitChange()");
        console.log("2. Wait for timelock, then finalize changes");
        console.log("3. MPC wallet signs EIP-7702 delegation to policy");
    }
}
