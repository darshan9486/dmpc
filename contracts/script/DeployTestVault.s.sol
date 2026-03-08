// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Script, console} from "forge-std/Script.sol";
import {TestUSDC} from "../src/TestUSDC.sol";
import {TestVault} from "../src/TestVault.sol";
import {MPCVaultPolicy} from "../src/MPCVaultPolicy.sol";

/// @notice Deploys TestUSDC + TestVault with MPC wallet as safe.
///         Also configures the policy contract to allow vault operations.
contract DeployTestVault is Script {
    function run() external {
        uint256 deployerKey = vm.envUint("DEPLOYER_PRIVATE_KEY");
        address mpcWallet = vm.envAddress("MPC_WALLET_ADDRESS");
        address deployer = vm.envAddress("DEPLOYER_ADDRESS");
        address policyContract = vm.envAddress("POLICY_CONTRACT");

        console.log("=== Deploying Test Vault on Base Sepolia ===");
        console.log("MPC Wallet (safe):", mpcWallet);
        console.log("Deployer/Admin:   ", deployer);

        vm.startBroadcast(deployerKey);

        // 1. Deploy test USDC
        TestUSDC usdc = new TestUSDC();
        console.log("TestUSDC deployed: ", address(usdc));

        // 2. Deploy test vault
        TestVault vault = new TestVault();
        console.log("TestVault deployed:", address(vault));

        // 3. Initialize vault with MPC wallet as safe
        vault.initialize(
            "DMPC Test Vault",
            "dmpTEST",
            address(usdc),
            mpcWallet,
            deployer,         // admin
            deployer          // valuationManager
        );
        console.log("Vault initialized with safe =", mpcWallet);

        // 4. Update policy contract: set vault address and approve vault functions
        MPCVaultPolicy policy = MPCVaultPolicy(payable(policyContract));

        // Set the vault address in the policy
        policy.setVaultAddress(address(vault));
        console.log("Policy vault set to:", address(vault));

        // Approve settleDeposit and settleRedeem function selectors
        bytes4 settleDepositSel = TestVault.settleDeposit.selector;
        bytes4 settleRedeemSel = TestVault.settleRedeem.selector;
        policy.setFunctionApproval(address(vault), settleDepositSel, true);
        policy.setFunctionApproval(address(vault), settleRedeemSel, true);
        console.log("Policy: approved settleDeposit + settleRedeem");

        // Approve USDC token in policy (for transfers/approvals)
        policy.setTokenApproval(address(usdc), true);
        console.log("Policy: approved tUSDC token");

        // 5. Mint test USDC to deployer for testing deposits
        usdc.mint(deployer, 1_000_000 * 1e6); // 1M tUSDC
        console.log("Minted 1M tUSDC to deployer");

        vm.stopBroadcast();

        console.log("");
        console.log("=== Deployment Summary ===");
        console.log("TestUSDC:      ", address(usdc));
        console.log("TestVault:     ", address(vault));
        console.log("Policy:        ", policyContract);
        console.log("Safe (MPC):    ", mpcWallet);
        console.log("");
        console.log("Test flow:");
        console.log("1. Approve vault to spend tUSDC");
        console.log("2. Call vault.requestDeposit(amount)");
        console.log("3. MPC wallet calls vault.settleDeposit(newTotalAssets)");
        console.log("4. User calls vault.claimShares()");
    }
}
