// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Script, console} from "forge-std/Script.sol";
import {MPCVaultPolicy} from "../src/MPCVaultPolicy.sol";

contract DeployPolicy is Script {
    function run() external {
        address owner = vm.envAddress("GOVERNANCE");
        address guardian = vm.envAddress("GUARDIAN");
        address vaultAddress = vm.envOr("VAULT_ADDRESS", address(0));
        uint256 maxTxValue = vm.envOr("MAX_TX_VALUE", uint256(10 ether));
        uint256 dailyLimit = vm.envOr("DAILY_LIMIT", uint256(100 ether));
        uint256 timelockDuration = vm.envOr("TIMELOCK_DURATION", uint256(48 hours));

        console.log("=== Deploying MPCVaultPolicy ===");
        console.log("Owner:            ", owner);
        console.log("Guardian:         ", guardian);
        console.log("Vault Address:    ", vaultAddress);
        console.log("Max Tx Value:     ", maxTxValue);
        console.log("Daily Limit:      ", dailyLimit);
        console.log("Timelock (sec):   ", timelockDuration);

        vm.startBroadcast();

        MPCVaultPolicy policy = new MPCVaultPolicy();
        console.log("Policy deployed:  ", address(policy));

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

        console.log("=== Deployment Complete ===");
        console.log("Policy contract:  ", address(policy));
    }
}
