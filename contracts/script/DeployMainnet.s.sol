// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Script, console} from "forge-std/Script.sol";
import {MPCVaultPolicy} from "../src/MPCVaultPolicy.sol";

/// @notice Minimal interface for Lagoon BeaconProxyFactory on Base Mainnet.
///         Factory address: 0x6FC0F2320483fa03FBFdF626DDbAE2CC4B112b51
interface IBeaconProxyFactory {
    function createBeaconProxy(bytes memory init, bytes32 salt) external returns (address);
}

/// @notice Lagoon vault InitStruct (matches v0.5.0)
struct LagoonInitStruct {
    address underlying;
    string name;
    string symbol;
    address safe;
    address whitelistManager;
    address valuationManager;
    address admin;
    address feeReceiver;
    uint16 managementRate;
    uint16 performanceRate;
    bool enableWhitelist;
    uint256 rateUpdateCooldown;
}

/// @notice Full mainnet deployment: MPCVaultPolicy + Lagoon Vault via factory.
///         Expects .env.mainnet loaded.
///
///         Step 1: Deploy MPCVaultPolicy with yield + options protocols whitelisted
///         Step 2: Deploy Lagoon vault via BeaconProxyFactory (MPC wallet = treasury)
///
///         The MPC wallet EOA IS the vault treasury. No Safe. EIP-7702 policy on the EOA.
///
///         Run:
///           source .env.mainnet
///           forge script script/DeployMainnet.s.sol:DeployAll --rpc-url $RPC_URL --broadcast --verify
contract DeployAll is Script {
    // ─── Base Mainnet Core ─────────────────────────────────────────
    address constant USDC = 0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913;
    address constant WETH = 0x4200000000000000000000000000000000000006;
    address constant LAGOON_FACTORY = 0x6FC0F2320483fa03FBFdF626DDbAE2CC4B112b51;

    // ─── Yield Protocols (Base Mainnet) ────────────────────────────
    address constant MORPHO = 0xBBBBBbbBBb9cC5e90e3b3Af64bdAF62C37EEFFCb;
    address constant AAVE_V3_POOL = 0xA238Dd80C259a72e81d7e4664a9801593F98d1c5;
    // Pendle Router V4 (Base) - for PT token minting/redeeming
    address constant PENDLE_ROUTER = 0x888888888889758F76e7103c6CbF23ABbF58F946;

    // ─── Function Selectors ────────────────────────────────────────

    // Morpho Blue (direct market supply/withdraw)
    bytes4 constant MORPHO_SUPPLY = bytes4(keccak256("supply((address,address,address,address,uint256),uint256,uint256,address,bytes)"));
    bytes4 constant MORPHO_WITHDRAW = bytes4(keccak256("withdraw((address,address,address,address,uint256),uint256,uint256,address,address)"));

    // Aave V3
    bytes4 constant AAVE_SUPPLY = bytes4(keccak256("supply(address,uint256,address,uint16)"));
    bytes4 constant AAVE_WITHDRAW = bytes4(keccak256("withdraw(address,uint256,address)"));

    // Pendle Router V4
    bytes4 constant PENDLE_SWAP_TOKEN_FOR_PT = bytes4(keccak256("swapExactTokenForPt(address,address,uint256,uint256,(uint256,uint256,uint256,uint256,uint256),address,(address,uint256,address,address,address,address))"));
    bytes4 constant PENDLE_REDEEM_PY_TO_TOKEN = bytes4(keccak256("redeemPyToToken(address,address,uint256,address,(address,uint256,address,address,address,address))"));

    // ERC20 (for token approvals and transfers)
    bytes4 constant ERC20_APPROVE = bytes4(keccak256("approve(address,uint256)"));
    bytes4 constant ERC20_TRANSFER = bytes4(keccak256("transfer(address,uint256)"));

    // ERC-4626 (MetaMorpho vaults, Pendle PT wrappers, etc.)
    bytes4 constant ERC4626_DEPOSIT = bytes4(keccak256("deposit(uint256,address)"));
    bytes4 constant ERC4626_WITHDRAW = bytes4(keccak256("withdraw(uint256,address,address)"));
    bytes4 constant ERC4626_REDEEM = bytes4(keccak256("redeem(uint256,address,address)"));

    function run() external {
        uint256 deployerKey = vm.envUint("DEPLOYER_PRIVATE_KEY");
        address deployer = vm.envAddress("DEPLOYER_ADDRESS");
        address mpcWallet = vm.envAddress("MPC_WALLET_ADDRESS");
        address guardian = vm.envAddress("GUARDIAN");

        uint256 maxTxValue = vm.envUint("MAX_TX_VALUE");
        uint256 dailyLimit = vm.envUint("DAILY_LIMIT");
        uint256 timelockDuration = vm.envOr("TIMELOCK_DURATION", uint256(48 hours));

        // Vault params
        string memory vaultName = vm.envString("VAULT_NAME");
        string memory vaultSymbol = vm.envString("VAULT_SYMBOL");
        address admin = vm.envAddress("ADMIN");
        address valuationManager = vm.envAddress("VALUATION_MANAGER");
        address whitelistManager = vm.envAddress("WHITELIST_MANAGER");
        address feeReceiver = vm.envAddress("FEE_RECEIVER");
        uint16 managementRate = uint16(vm.envUint("MANAGEMENT_RATE"));
        uint16 performanceRate = uint16(vm.envUint("PERFORMANCE_RATE"));
        bool enableWhitelist = vm.envBool("ENABLE_WHITELIST");
        uint256 rateUpdateCooldown = vm.envUint("RATE_UPDATE_COOLDOWN");

        require(mpcWallet != address(0), "MPC_WALLET_ADDRESS required");

        console.log("========================================");
        console.log("  DV Structured Vault - Base Mainnet");
        console.log("========================================");
        console.log("MPC Wallet (treasury):", mpcWallet);
        console.log("");

        // ─── Step 1: Deploy MPCVaultPolicy ───────────────────────────

        console.log("--- Step 1: Deploy MPCVaultPolicy ---");
        console.log("Owner (governance):", deployer);
        console.log("Guardian:          ", guardian);

        vm.startBroadcast(deployerKey);

        // ── Build protocol + function whitelists ──
        //
        // On-chain policy whitelists what the MPC wallet can do on Base.
        // Cross-chain activity (Derive, perp DEXes on Arbitrum, etc.) is
        // governed by the off-chain risk engine in the Nitro Enclave -
        // EIP-7702 delegation is per-chain.
        //
        // Protocols whitelisted at deploy:
        //   [0] Morpho Blue    - direct market supply/withdraw
        //   [1] Aave V3 Pool   - supply/withdraw
        //   [2] Pendle Router   - swap to PT tokens, redeem PT to underlying
        //   [3] USDC            - approve/transfer (for protocol interactions + redemptions)
        //   [4] WETH            - approve/transfer (for wrapping/protocol interactions)
        //
        // Additional protocols can be added post-deploy via timelock:
        //   - MetaMorpho vaults (ERC-4626 deposit/withdraw/redeem)
        //   - Uniswap/Aerodrome routers (for hedging/rebalancing)
        //   - Bridge contracts (for cross-chain deployment)
        //   - Options protocol settlement contracts on Base

        // Optional: MetaMorpho vault address (set to address(0) to skip)
        address metamorphoVault = vm.envOr("METAMORPHO_VAULT", address(0));
        bool useMetaMorpho = metamorphoVault != address(0);

        uint256 protocolCount = useMetaMorpho ? 6 : 5;
        address[] memory protocols = new address[](protocolCount);
        protocols[0] = MORPHO;
        protocols[1] = AAVE_V3_POOL;
        protocols[2] = PENDLE_ROUTER;
        protocols[3] = USDC;
        protocols[4] = WETH;

        bytes4[][] memory selectors = new bytes4[][](protocolCount);

        // Morpho Blue
        selectors[0] = new bytes4[](2);
        selectors[0][0] = MORPHO_SUPPLY;
        selectors[0][1] = MORPHO_WITHDRAW;

        // Aave V3
        selectors[1] = new bytes4[](2);
        selectors[1][0] = AAVE_SUPPLY;
        selectors[1][1] = AAVE_WITHDRAW;

        // Pendle Router
        selectors[2] = new bytes4[](2);
        selectors[2][0] = PENDLE_SWAP_TOKEN_FOR_PT;
        selectors[2][1] = PENDLE_REDEEM_PY_TO_TOKEN;

        // USDC (approve + transfer)
        selectors[3] = new bytes4[](2);
        selectors[3][0] = ERC20_APPROVE;
        selectors[3][1] = ERC20_TRANSFER;

        // WETH (approve + transfer)
        selectors[4] = new bytes4[](2);
        selectors[4][0] = ERC20_APPROVE;
        selectors[4][1] = ERC20_TRANSFER;

        // MetaMorpho vault (ERC-4626)
        if (useMetaMorpho) {
            protocols[5] = metamorphoVault;
            selectors[5] = new bytes4[](3);
            selectors[5][0] = ERC4626_DEPOSIT;
            selectors[5][1] = ERC4626_WITHDRAW;
            selectors[5][2] = ERC4626_REDEEM;
            console.log("MetaMorpho vault:", metamorphoVault);
        }

        // Token whitelist (assets the wallet may hold/transfer)
        address[] memory tokens = new address[](2);
        tokens[0] = USDC;
        tokens[1] = WETH;

        MPCVaultPolicy policy = new MPCVaultPolicy();

        policy.initialize(MPCVaultPolicy.InitParams({
            owner: deployer,
            guardian: guardian,
            vaultAddress: address(0), // Set after vault deploy via timelock
            maxTxValue: maxTxValue,
            dailyLimit: dailyLimit,
            timelockDuration: timelockDuration,
            protocols: protocols,
            protocolSelectors: selectors,
            tokens: tokens
        }));

        console.log("Policy deployed:   ", address(policy));

        // ─── Step 2: Deploy Lagoon Vault via Factory ─────────────────
        //
        // Lagoon's InitStruct `safe` field = the treasury address.
        // We use the MPC wallet EOA directly - no Gnosis Safe.

        console.log("");
        console.log("--- Step 2: Deploy Lagoon Vault ---");
        console.log("Factory:           ", LAGOON_FACTORY);
        console.log("Underlying (USDC): ", USDC);
        console.log("Treasury (MPC):    ", mpcWallet);

        LagoonInitStruct memory init = LagoonInitStruct({
            underlying: USDC,
            name: vaultName,
            symbol: vaultSymbol,
            safe: mpcWallet,  // MPC wallet EOA is the treasury
            whitelistManager: whitelistManager,
            valuationManager: valuationManager,
            admin: admin,
            feeReceiver: feeReceiver,
            managementRate: managementRate,
            performanceRate: performanceRate,
            enableWhitelist: enableWhitelist,
            rateUpdateCooldown: rateUpdateCooldown
        });

        bytes32 salt = keccak256(abi.encode(init.symbol, block.timestamp));
        IBeaconProxyFactory factory = IBeaconProxyFactory(LAGOON_FACTORY);
        address vault = factory.createBeaconProxy(abi.encode(init), salt);

        console.log("Vault deployed:    ", vault);

        vm.stopBroadcast();

        // ─── Summary ─────────────────────────────────────────────────

        console.log("");
        console.log("========================================");
        console.log("  Deployment Summary");
        console.log("========================================");
        console.log("Policy Contract:   ", address(policy));
        console.log("Vault Proxy:       ", vault);
        console.log("MPC Wallet:        ", mpcWallet);
        console.log("Underlying:        ", USDC);
        console.log("");
        console.log("Whitelisted Protocols (Base):");
        console.log("  - Morpho Blue:   ", MORPHO);
        console.log("  - Aave V3:       ", AAVE_V3_POOL);
        console.log("  - Pendle Router: ", PENDLE_ROUTER);
        console.log("  - USDC:          ", USDC);
        console.log("  - WETH:          ", WETH);
        if (useMetaMorpho) {
            console.log("  - MetaMorpho:    ", metamorphoVault);
        }
        console.log("");
        console.log("Cross-chain (Derive, perp DEXes, bridges):");
        console.log("  Governed by off-chain risk engine (Nitro Enclave).");
        console.log("  EIP-7702 policy is Base-only; enclave evaluates all chains.");
        console.log("");
        console.log("Next Steps:");
        console.log("1. Set vault address on policy via timelock: submitChange() + finalizeChange()");
        console.log("2. Delegate MPC wallet to policy contract via EIP-7702");
        console.log("3. Start vault operator service");
        console.log("4. Test with small USDC deposit");
    }
}

/// @notice Deploy only the MPCVaultPolicy (standalone, useful for testing)
contract DeployPolicyMainnet is Script {
    address constant USDC = 0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913;
    address constant WETH = 0x4200000000000000000000000000000000000006;
    address constant MORPHO = 0xBBBBBbbBBb9cC5e90e3b3Af64bdAF62C37EEFFCb;
    address constant AAVE_V3_POOL = 0xA238Dd80C259a72e81d7e4664a9801593F98d1c5;
    address constant PENDLE_ROUTER = 0x888888888889758F76e7103c6CbF23ABbF58F946;

    function run() external {
        uint256 deployerKey = vm.envUint("DEPLOYER_PRIVATE_KEY");
        address deployer = vm.envAddress("DEPLOYER_ADDRESS");
        address guardian = vm.envAddress("GUARDIAN");
        uint256 maxTxValue = vm.envUint("MAX_TX_VALUE");
        uint256 dailyLimit = vm.envUint("DAILY_LIMIT");
        uint256 timelockDuration = vm.envOr("TIMELOCK_DURATION", uint256(48 hours));

        vm.startBroadcast(deployerKey);

        address[] memory protocols = new address[](5);
        protocols[0] = MORPHO;
        protocols[1] = AAVE_V3_POOL;
        protocols[2] = PENDLE_ROUTER;
        protocols[3] = USDC;
        protocols[4] = WETH;

        bytes4[][] memory selectors = new bytes4[][](5);
        // Morpho Blue
        selectors[0] = new bytes4[](2);
        selectors[0][0] = bytes4(keccak256("supply((address,address,address,address,uint256),uint256,uint256,address,bytes)"));
        selectors[0][1] = bytes4(keccak256("withdraw((address,address,address,address,uint256),uint256,uint256,address,address)"));
        // Aave V3
        selectors[1] = new bytes4[](2);
        selectors[1][0] = bytes4(keccak256("supply(address,uint256,address,uint16)"));
        selectors[1][1] = bytes4(keccak256("withdraw(address,uint256,address)"));
        // Pendle Router
        selectors[2] = new bytes4[](2);
        selectors[2][0] = bytes4(keccak256("swapExactTokenForPt(address,address,uint256,uint256,(uint256,uint256,uint256,uint256,uint256),address,(address,uint256,address,address,address,address))"));
        selectors[2][1] = bytes4(keccak256("redeemPyToToken(address,address,uint256,address,(address,uint256,address,address,address,address))"));
        // USDC
        selectors[3] = new bytes4[](2);
        selectors[3][0] = bytes4(keccak256("approve(address,uint256)"));
        selectors[3][1] = bytes4(keccak256("transfer(address,uint256)"));
        // WETH
        selectors[4] = new bytes4[](2);
        selectors[4][0] = bytes4(keccak256("approve(address,uint256)"));
        selectors[4][1] = bytes4(keccak256("transfer(address,uint256)"));

        address[] memory tokens = new address[](2);
        tokens[0] = USDC;
        tokens[1] = WETH;

        MPCVaultPolicy policy = new MPCVaultPolicy();
        policy.initialize(MPCVaultPolicy.InitParams({
            owner: deployer,
            guardian: guardian,
            vaultAddress: address(0),
            maxTxValue: maxTxValue,
            dailyLimit: dailyLimit,
            timelockDuration: timelockDuration,
            protocols: protocols,
            protocolSelectors: selectors,
            tokens: tokens
        }));

        vm.stopBroadcast();

        console.log("MPCVaultPolicy deployed:", address(policy));
    }
}

/// @notice Deploy only the Lagoon Vault (when policy already exists).
///         MPC wallet EOA is the treasury - no Safe needed.
contract DeployVaultMainnet is Script {
    address constant USDC = 0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913;
    address constant LAGOON_FACTORY = 0x6FC0F2320483fa03FBFdF626DDbAE2CC4B112b51;

    function run() external {
        uint256 deployerKey = vm.envUint("DEPLOYER_PRIVATE_KEY");
        address mpcWallet = vm.envAddress("MPC_WALLET_ADDRESS");

        string memory vaultName = vm.envString("VAULT_NAME");
        string memory vaultSymbol = vm.envString("VAULT_SYMBOL");
        address admin = vm.envAddress("ADMIN");
        address valuationManager = vm.envAddress("VALUATION_MANAGER");
        address whitelistManager = vm.envAddress("WHITELIST_MANAGER");
        address feeReceiver = vm.envAddress("FEE_RECEIVER");
        uint16 managementRate = uint16(vm.envUint("MANAGEMENT_RATE"));
        uint16 performanceRate = uint16(vm.envUint("PERFORMANCE_RATE"));
        bool enableWhitelist = vm.envBool("ENABLE_WHITELIST");
        uint256 rateUpdateCooldown = vm.envUint("RATE_UPDATE_COOLDOWN");

        require(mpcWallet != address(0), "MPC_WALLET_ADDRESS required");

        vm.startBroadcast(deployerKey);

        LagoonInitStruct memory init = LagoonInitStruct({
            underlying: USDC,
            name: vaultName,
            symbol: vaultSymbol,
            safe: mpcWallet,  // MPC wallet EOA is the treasury
            whitelistManager: whitelistManager,
            valuationManager: valuationManager,
            admin: admin,
            feeReceiver: feeReceiver,
            managementRate: managementRate,
            performanceRate: performanceRate,
            enableWhitelist: enableWhitelist,
            rateUpdateCooldown: rateUpdateCooldown
        });

        bytes32 salt = keccak256(abi.encode(init.symbol, block.timestamp));
        address vault = IBeaconProxyFactory(LAGOON_FACTORY).createBeaconProxy(abi.encode(init), salt);

        vm.stopBroadcast();

        console.log("Vault proxy deployed:", vault);
        console.log("MPC wallet treasury: ", mpcWallet);
    }
}
