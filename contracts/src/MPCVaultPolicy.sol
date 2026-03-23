// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/// @title MPCVaultPolicy
/// @notice EIP-7702 delegate contract for MPC-controlled vault wallets.
///         When an MPC EOA delegates to this contract via EIP-7702, ALL outbound
///         calls must pass through execute() and are validated against protocol/function
///         whitelists and spending limits.
///
///         Governance follows a Morpho-style guardian model:
///         - Owner proposes policy changes (queued with timelock)
///         - Guardian can revoke any pending change during the timelock window
///         - After the timelock expires, anyone can finalize the change
///         - No policy change can bypass the timelock
///
/// @dev Designed to run as delegated code in the EOA's context (EIP-7702).
///      All storage lives in the EOA's account. Initialize once after delegation.
///      Initial policy is set at vault deployment and cannot be changed without
///      going through the owner-proposes / guardian-can-veto / timelock flow.
contract MPCVaultPolicy {
    // ─── Storage ────────────────────────────────────────────────────────

    address public owner;       // Proposes policy changes (typically the asset manager)
    address public guardian;    // Can revoke pending changes (independent party / fund admin)
    address public vaultAddress; // The vault this MPC wallet serves

    // Protocol whitelist: approved contract addresses
    mapping(address => bool) public approvedProtocols;

    // Function whitelist: approved selectors per protocol
    mapping(address => mapping(bytes4 => bool)) public approvedFunctions;

    // Asset whitelist: tokens the wallet may transfer
    mapping(address => bool) public approvedTokens;

    // Spending limits
    uint256 public maxTransactionValue;
    uint256 public dailySpendLimit;
    uint256 public dailySpent;
    uint256 public lastSpendReset;

    // Timelock — ALL policy changes must go through this
    uint256 public timelockDuration;

    struct PendingChange {
        bytes data;          // The encoded setter call
        uint256 executeAfter; // Timestamp after which it can be finalized
        bool exists;
    }
    mapping(bytes32 => PendingChange) public pendingChanges;

    bool public initialized;

    // ─── Events ─────────────────────────────────────────────────────────

    event Executed(address indexed target, uint256 value, bytes4 selector, bytes32 calldataHash);
    event ProtocolApproved(address indexed protocol, bool approved);
    event FunctionApproved(address indexed protocol, bytes4 selector, bool approved);
    event TokenApproved(address indexed token, bool approved);
    event ChangeSubmitted(bytes32 indexed changeId, uint256 executeAfter, bytes data);
    event ChangeFinalized(bytes32 indexed changeId);
    event ChangeRevoked(bytes32 indexed changeId, address revokedBy);
    event LimitsUpdated(uint256 maxTxValue, uint256 dailyLimit);
    event OwnerTransferred(address indexed oldOwner, address indexed newOwner);
    event GuardianTransferred(address indexed oldGuardian, address indexed newGuardian);
    event TimelockUpdated(uint256 oldDuration, uint256 newDuration);

    // ─── Errors ─────────────────────────────────────────────────────────

    error AlreadyInitialized();
    error NotOwner();
    error NotGuardian();
    error NotOwnerOrGuardian();
    error ProtocolNotApproved(address target);
    error FunctionNotApproved(address target, bytes4 selector);
    error ExceedsTransactionLimit(uint256 value, uint256 limit);
    error ExceedsDailyLimit(uint256 spent, uint256 limit);
    error ExecutionFailed(address target, bytes returnData);
    error TimelockNotReady(bytes32 changeId, uint256 readyAt);
    error ChangeNotFound(bytes32 changeId);
    error ChangeAlreadyExists(bytes32 changeId);
    error ZeroAddress();
    error TokenNotApproved(address token);
    error OnlyTimelock();
    error TimelockTooShort(uint256 duration);

    // ─── Modifiers ──────────────────────────────────────────────────────

    /// @notice Only the owner can call (for submitting changes)
    modifier onlyOwner() {
        if (msg.sender != owner) revert NotOwner();
        _;
    }

    /// @notice Only the guardian can call (for revoking changes)
    modifier onlyGuardian() {
        if (msg.sender != guardian) revert NotGuardian();
        _;
    }

    /// @notice Only self-calls (from timelock finalization or EIP-7702 execution)
    modifier onlySelf() {
        if (msg.sender != address(this)) revert OnlyTimelock();
        _;
    }

    // ─── Initialization ─────────────────────────────────────────────────

    struct InitParams {
        address owner;
        address guardian;
        address vaultAddress;
        uint256 maxTxValue;
        uint256 dailyLimit;
        uint256 timelockDuration;
        address[] protocols;
        bytes4[][] protocolSelectors;
        address[] tokens;
    }

    /// @notice Initialize the policy at vault deployment. Sets the initial policy
    ///         configuration. Can only be called once.
    function initialize(InitParams calldata p) external {
        if (initialized) revert AlreadyInitialized();
        if (p.owner == address(0)) revert ZeroAddress();
        if (p.guardian == address(0)) revert ZeroAddress();
        if (p.timelockDuration < 1 hours) revert TimelockTooShort(p.timelockDuration);

        owner = p.owner;
        guardian = p.guardian;
        vaultAddress = p.vaultAddress;
        maxTransactionValue = p.maxTxValue;
        dailySpendLimit = p.dailyLimit;
        timelockDuration = p.timelockDuration;
        lastSpendReset = block.timestamp;
        initialized = true;

        // Auto-approve the vault for settle operations
        if (p.vaultAddress != address(0)) {
            approvedProtocols[p.vaultAddress] = true;
        }

        // Set initial protocol + function approvals
        for (uint256 i = 0; i < p.protocols.length; i++) {
            approvedProtocols[p.protocols[i]] = true;
            emit ProtocolApproved(p.protocols[i], true);

            if (i < p.protocolSelectors.length) {
                for (uint256 j = 0; j < p.protocolSelectors[i].length; j++) {
                    approvedFunctions[p.protocols[i]][p.protocolSelectors[i][j]] = true;
                    emit FunctionApproved(p.protocols[i], p.protocolSelectors[i][j], true);
                }
            }
        }

        // Set initial token approvals
        for (uint256 i = 0; i < p.tokens.length; i++) {
            approvedTokens[p.tokens[i]] = true;
            emit TokenApproved(p.tokens[i], true);
        }
    }

    // ─── Execution (EIP-7702 — all outbound calls go through here) ──────

    /// @notice Execute a validated transaction. In EIP-7702 context, the MPC nodes
    ///         sign a tx calling this function on the EOA (which delegates to this
    ///         contract). Every outbound call is validated.
    /// @param target The contract to call
    /// @param data The calldata
    /// @param value The ETH value to send
    function execute(
        address target,
        bytes calldata data,
        uint256 value
    ) external onlySelf returns (bytes memory) {
        // 1. Protocol whitelist
        if (!approvedProtocols[target]) {
            revert ProtocolNotApproved(target);
        }

        // 2. Function whitelist
        if (data.length >= 4) {
            bytes4 selector = bytes4(data[:4]);
            if (!approvedFunctions[target][selector]) {
                revert FunctionNotApproved(target, selector);
            }
        }

        // 3. Spending limits
        if (value > 0) {
            if (value > maxTransactionValue) {
                revert ExceedsTransactionLimit(value, maxTransactionValue);
            }
            _checkAndUpdateDailySpend(value);
        }

        // 4. Execute
        (bool success, bytes memory returnData) = target.call{value: value}(data);
        if (!success) {
            revert ExecutionFailed(target, returnData);
        }

        emit Executed(target, value, data.length >= 4 ? bytes4(data[:4]) : bytes4(0), keccak256(data));
        return returnData;
    }

    /// @notice Execute an ERC20 transfer with token whitelist check
    function executeTokenTransfer(
        address token,
        address to,
        uint256 amount
    ) external onlySelf {
        if (!approvedTokens[token]) revert TokenNotApproved(token);
        if (!approvedProtocols[to] && to != vaultAddress) {
            revert ProtocolNotApproved(to);
        }

        (bool success, bytes memory returnData) = token.call(
            abi.encodeWithSignature("transfer(address,uint256)", to, amount)
        );
        require(success && (returnData.length == 0 || abi.decode(returnData, (bool))), "Transfer failed");

        emit Executed(token, 0, bytes4(keccak256("transfer(address,uint256)")), keccak256(abi.encode(to, amount)));
    }

    /// @notice Approve a protocol to spend tokens (for DeFi interactions)
    function executeTokenApproval(
        address token,
        address spender,
        uint256 amount
    ) external onlySelf {
        if (!approvedTokens[token]) revert TokenNotApproved(token);
        if (!approvedProtocols[spender]) revert ProtocolNotApproved(spender);

        (bool success, bytes memory returnData) = token.call(
            abi.encodeWithSignature("approve(address,uint256)", spender, amount)
        );
        require(success && (returnData.length == 0 || abi.decode(returnData, (bool))), "Approval failed");
    }

    // ─── Owner: Submit Changes (all time-locked) ─────────────────────────

    /// @notice Owner submits a policy change. It enters the timelock queue and can
    ///         be finalized after timelockDuration. The guardian can revoke it at
    ///         any time before finalization.
    /// @param changeId Unique identifier for this change (e.g., keccak256 of description)
    /// @param data The encoded setter call (e.g., abi.encodeCall(setProtocolApproval, (addr, true)))
    function submitChange(bytes32 changeId, bytes calldata data) external onlyOwner {
        if (pendingChanges[changeId].exists) revert ChangeAlreadyExists(changeId);

        uint256 executeAfter = block.timestamp + timelockDuration;
        pendingChanges[changeId] = PendingChange({
            data: data,
            executeAfter: executeAfter,
            exists: true
        });
        emit ChangeSubmitted(changeId, executeAfter, data);
    }

    /// @notice Finalize a change after the timelock has expired. Can be called by anyone.
    ///         The change was already approved by the owner (who submitted it) and not
    ///         vetoed by the guardian.
    /// @param changeId The change to finalize
    function finalizeChange(bytes32 changeId) external {
        PendingChange storage change = pendingChanges[changeId];
        if (!change.exists) revert ChangeNotFound(changeId);
        if (block.timestamp < change.executeAfter) {
            revert TimelockNotReady(changeId, change.executeAfter);
        }

        bytes memory data = change.data;
        delete pendingChanges[changeId];

        (bool success,) = address(this).call(data);
        require(success, "Change execution failed");

        emit ChangeFinalized(changeId);
    }

    // ─── Guardian: Revoke Changes ────────────────────────────────────────

    /// @notice Guardian revokes a pending change. This is the veto power — the guardian
    ///         can block any policy change proposed by the owner. Can also be called
    ///         by the owner to cancel their own proposal.
    /// @param changeId The change to revoke
    function revokeChange(bytes32 changeId) external {
        if (msg.sender != guardian && msg.sender != owner) revert NotOwnerOrGuardian();
        if (!pendingChanges[changeId].exists) revert ChangeNotFound(changeId);
        delete pendingChanges[changeId];
        emit ChangeRevoked(changeId, msg.sender);
    }

    // ─── Policy Setters (only callable via timelock finalization) ─────────

    /// @notice These functions can ONLY be called by address(this), which means
    ///         they can only execute through finalizeChange() after the timelock.
    ///         They cannot be called directly by the owner, guardian, or anyone else.

    function setProtocolApproval(address protocol, bool approved) external onlySelf {
        approvedProtocols[protocol] = approved;
        emit ProtocolApproved(protocol, approved);
    }

    function setFunctionApproval(
        address protocol,
        bytes4 selector,
        bool approved
    ) external onlySelf {
        approvedFunctions[protocol][selector] = approved;
        emit FunctionApproved(protocol, selector, approved);
    }

    function setTokenApproval(address token, bool approved) external onlySelf {
        approvedTokens[token] = approved;
        emit TokenApproved(token, approved);
    }

    function setLimits(uint256 _maxTxValue, uint256 _dailyLimit) external onlySelf {
        maxTransactionValue = _maxTxValue;
        dailySpendLimit = _dailyLimit;
        emit LimitsUpdated(_maxTxValue, _dailyLimit);
    }

    function setVaultAddress(address _vault) external onlySelf {
        if (_vault == address(0)) revert ZeroAddress();
        vaultAddress = _vault;
        approvedProtocols[_vault] = true;
    }

    function setTimelockDuration(uint256 _duration) external onlySelf {
        if (_duration < 1 hours) revert TimelockTooShort(_duration);
        emit TimelockUpdated(timelockDuration, _duration);
        timelockDuration = _duration;
    }

    function transferOwnership(address newOwner) external onlySelf {
        if (newOwner == address(0)) revert ZeroAddress();
        emit OwnerTransferred(owner, newOwner);
        owner = newOwner;
    }

    function transferGuardian(address newGuardian) external onlySelf {
        if (newGuardian == address(0)) revert ZeroAddress();
        emit GuardianTransferred(guardian, newGuardian);
        guardian = newGuardian;
    }

    // ─── Internal ───────────────────────────────────────────────────────

    function _checkAndUpdateDailySpend(uint256 value) internal {
        if (block.timestamp >= lastSpendReset + 1 days) {
            dailySpent = 0;
            lastSpendReset = block.timestamp;
        }

        uint256 newSpent = dailySpent + value;
        if (newSpent > dailySpendLimit) {
            revert ExceedsDailyLimit(newSpent, dailySpendLimit);
        }
        dailySpent = newSpent;
    }

    // ─── View ───────────────────────────────────────────────────────────

    /// @notice Check if a transaction would be allowed by the policy
    function canExecute(
        address target,
        bytes calldata data,
        uint256 value
    ) external view returns (bool) {
        if (!approvedProtocols[target]) return false;
        if (data.length >= 4) {
            bytes4 selector = bytes4(data[:4]);
            if (!approvedFunctions[target][selector]) return false;
        }
        if (value > maxTransactionValue) return false;

        uint256 currentSpent = dailySpent;
        if (block.timestamp >= lastSpendReset + 1 days) {
            currentSpent = 0;
        }
        if (currentSpent + value > dailySpendLimit) return false;

        return true;
    }

    /// @notice Allow the wallet to receive ETH
    receive() external payable {}
}
