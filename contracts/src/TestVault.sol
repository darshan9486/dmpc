// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {IERC20} from "forge-std/interfaces/IERC20.sol";

/// @title TestVault
/// @notice Minimal ERC-7540-style vault for testing MPC wallet as `safe`.
///         Replicates the key Lagoon vault interfaces without the full stack.
///         NOT for production — just proves the MPC ↔ vault flow works.
contract TestVault {
    // ─── Storage ────────────────────────────────────────────────────

    string public name;
    string public symbol;
    IERC20 public underlying;
    address public safe;       // MPC wallet address
    address public admin;
    address public valuationManager;

    uint256 public totalAssets;
    uint256 public totalShares;
    uint256 public epoch;

    // Pending deposits: user → amount
    mapping(address => uint256) public pendingDeposits;
    address[] public pendingDepositors;

    // Pending redeems: user → shares
    mapping(address => uint256) public pendingRedeems;
    address[] public pendingRedeemers;

    // User shares
    mapping(address => uint256) public shares;

    // Claimable after settlement
    mapping(address => uint256) public claimableShares;
    mapping(address => uint256) public claimableAssets;

    bool public initialized;

    // ─── Events ─────────────────────────────────────────────────────

    event DepositRequested(address indexed user, uint256 assets, uint256 epoch);
    event RedeemRequested(address indexed user, uint256 shares, uint256 epoch);
    event DepositSettled(uint256 epoch, uint256 totalAssets, uint256 depositorCount);
    event RedeemSettled(uint256 epoch, uint256 totalAssets, uint256 redeemerCount);
    event SharesClaimed(address indexed user, uint256 shares);
    event AssetsClaimed(address indexed user, uint256 assets);

    // ─── Errors ─────────────────────────────────────────────────────

    error NotSafe();
    error NotAdmin();
    error AlreadyInitialized();
    error ZeroAmount();
    error InsufficientShares();

    // ─── Modifiers ──────────────────────────────────────────────────

    modifier onlySafe() {
        if (msg.sender != safe) revert NotSafe();
        _;
    }

    modifier onlyAdmin() {
        if (msg.sender != admin) revert NotAdmin();
        _;
    }

    // ─── Initialize ─────────────────────────────────────────────────

    function initialize(
        string memory _name,
        string memory _symbol,
        address _underlying,
        address _safe,
        address _admin,
        address _valuationManager
    ) external {
        if (initialized) revert AlreadyInitialized();
        name = _name;
        symbol = _symbol;
        underlying = IERC20(_underlying);
        safe = _safe;
        admin = _admin;
        valuationManager = _valuationManager;
        initialized = true;
    }

    // ─── User Actions ───────────────────────────────────────────────

    /// @notice Request a deposit (async ERC-7540 style)
    /// @param assets Amount of underlying tokens to deposit
    function requestDeposit(uint256 assets) external {
        if (assets == 0) revert ZeroAmount();
        underlying.transferFrom(msg.sender, address(this), assets);

        if (pendingDeposits[msg.sender] == 0) {
            pendingDepositors.push(msg.sender);
        }
        pendingDeposits[msg.sender] += assets;

        emit DepositRequested(msg.sender, assets, epoch);
    }

    /// @notice Request a redemption (async ERC-7540 style)
    /// @param _shares Amount of shares to redeem
    function requestRedeem(uint256 _shares) external {
        if (_shares == 0) revert ZeroAmount();
        if (shares[msg.sender] < _shares) revert InsufficientShares();

        shares[msg.sender] -= _shares;
        if (pendingRedeems[msg.sender] == 0) {
            pendingRedeemers.push(msg.sender);
        }
        pendingRedeems[msg.sender] += _shares;

        emit RedeemRequested(msg.sender, _shares, epoch);
    }

    /// @notice Claim shares after deposit settlement
    function claimShares() external {
        uint256 amount = claimableShares[msg.sender];
        if (amount == 0) revert ZeroAmount();
        claimableShares[msg.sender] = 0;
        shares[msg.sender] += amount;
        emit SharesClaimed(msg.sender, amount);
    }

    /// @notice Claim assets after redeem settlement
    function claimAssets() external {
        uint256 amount = claimableAssets[msg.sender];
        if (amount == 0) revert ZeroAmount();
        claimableAssets[msg.sender] = 0;
        underlying.transfer(msg.sender, amount);
        emit AssetsClaimed(msg.sender, amount);
    }

    // ─── Safe Actions (MPC wallet) ──────────────────────────────────

    /// @notice Settle pending deposits. Called by the MPC wallet (safe).
    ///         Transfers deposited assets to the safe and mints shares.
    /// @param _newTotalAssets Updated NAV including new deposits
    function settleDeposit(uint256 _newTotalAssets) external onlySafe {
        uint256 depositorCount = pendingDepositors.length;

        for (uint256 i = 0; i < depositorCount; i++) {
            address user = pendingDepositors[i];
            uint256 assets = pendingDeposits[user];
            if (assets == 0) continue;

            // Calculate shares: assets * totalShares / totalAssets
            uint256 newShares;
            if (totalShares == 0 || totalAssets == 0) {
                newShares = assets; // 1:1 for first deposit
            } else {
                newShares = (assets * totalShares) / totalAssets;
            }

            claimableShares[user] = newShares;
            totalShares += newShares;
            pendingDeposits[user] = 0;
        }

        // Transfer all pending assets to safe
        uint256 balance = underlying.balanceOf(address(this));
        if (balance > 0) {
            underlying.transfer(safe, balance);
        }

        totalAssets = _newTotalAssets;
        epoch++;
        delete pendingDepositors;

        emit DepositSettled(epoch, _newTotalAssets, depositorCount);
    }

    /// @notice Settle pending redeems. Called by the MPC wallet (safe).
    ///         Safe must have approved this contract to pull assets.
    /// @param _newTotalAssets Updated NAV after redemptions
    function settleRedeem(uint256 _newTotalAssets) external onlySafe {
        uint256 redeemerCount = pendingRedeemers.length;
        uint256 totalAssetsToReturn = 0;

        for (uint256 i = 0; i < redeemerCount; i++) {
            address user = pendingRedeemers[i];
            uint256 userShares = pendingRedeems[user];
            if (userShares == 0) continue;

            // Calculate assets: shares * totalAssets / totalShares
            uint256 assets = (userShares * totalAssets) / totalShares;
            claimableAssets[user] = assets;
            totalShares -= userShares;
            totalAssetsToReturn += assets;
            pendingRedeems[user] = 0;
        }

        // Pull assets from safe back to vault
        if (totalAssetsToReturn > 0) {
            underlying.transferFrom(safe, address(this), totalAssetsToReturn);
        }

        totalAssets = _newTotalAssets;
        epoch++;
        delete pendingRedeemers;

        emit RedeemSettled(epoch, _newTotalAssets, redeemerCount);
    }

    // ─── Views ──────────────────────────────────────────────────────

    function sharePrice() external view returns (uint256) {
        if (totalShares == 0) return 1e18;
        return (totalAssets * 1e18) / totalShares;
    }

    function pendingDepositOf(address user) external view returns (uint256) {
        return pendingDeposits[user];
    }

    function pendingRedeemOf(address user) external view returns (uint256) {
        return pendingRedeems[user];
    }
}
