// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Script, console} from "forge-std/Script.sol";
import {MockAavePool} from "../src/MockAavePool.sol";
import {MPCVaultPolicy} from "../src/MPCVaultPolicy.sol";

/// @notice Deploys MockAavePool and configures the policy to allow MPC wallet to use it.
contract DeployMockAave is Script {
    function run() external {
        uint256 deployerKey = vm.envUint("DEPLOYER_PRIVATE_KEY");
        address policyContract = vm.envAddress("POLICY_CONTRACT");

        vm.startBroadcast(deployerKey);

        // Deploy mock Aave
        MockAavePool aave = new MockAavePool();
        console.log("MockAavePool deployed:", address(aave));

        // Configure policy: approve Aave as a protocol
        MPCVaultPolicy policy = MPCVaultPolicy(payable(policyContract));
        policy.setProtocolApproval(address(aave), true);
        console.log("Policy: Aave approved as protocol");

        // Approve supply() and withdraw() function selectors
        policy.setFunctionApproval(address(aave), MockAavePool.supply.selector, true);
        policy.setFunctionApproval(address(aave), MockAavePool.withdraw.selector, true);
        console.log("Policy: supply() and withdraw() approved");

        // Also approve the USDC token contract as a protocol (for approve calls)
        address usdc = vm.envAddress("TEST_USDC");
        policy.setProtocolApproval(usdc, true);
        // approve(address,uint256) selector
        policy.setFunctionApproval(usdc, bytes4(keccak256("approve(address,uint256)")), true);
        console.log("Policy: USDC approve() approved");

        vm.stopBroadcast();

        console.log("");
        console.log("=== MockAavePool ===");
        console.log("Address:", address(aave));
    }
}
