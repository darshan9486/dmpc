// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/// @title AttestationRegistry
/// @notice On-chain registry of approved Nitro Enclave image hashes (PCR values).
///         Anyone can verify that a node's attestation matches the audited, approved
///         enclave image. Updated only via timelocked governance with guardian veto.
///
///         PCR values (Platform Configuration Registers):
///           PCR0 = Enclave image hash (the code)
///           PCR1 = Kernel hash
///           PCR2 = Application hash
///
///         If a node operator deploys a rogue enclave, its PCR values won't match
///         this registry — detectable by anyone, not just the other MPC nodes.
contract AttestationRegistry {
    // ─── Storage ──────────────────────────────────────────────────────

    address public owner;       // Same governance as MPCVaultPolicy
    address public guardian;    // Same guardian — can veto image updates

    // Approved enclave image PCR values
    bytes32 public approvedPCR0;  // Enclave image hash
    bytes32 public approvedPCR1;  // Kernel hash
    bytes32 public approvedPCR2;  // Application hash
    uint256 public imageUpdatedAt; // When the current image was approved

    // Timelock
    uint256 public timelockDuration;

    struct PendingUpdate {
        bytes32 pcr0;
        bytes32 pcr1;
        bytes32 pcr2;
        uint256 executeAfter;
        bool exists;
    }
    mapping(bytes32 => PendingUpdate) public pendingUpdates;

    // Node attestation tracking
    struct NodeAttestation {
        bytes32 pcr0;
        bytes32 pcr1;
        bytes32 pcr2;
        uint256 attestedAt;
        bool matches;       // Did it match approved image at time of check?
    }
    mapping(address => NodeAttestation) public nodeAttestations;
    address[] public registeredNodes;

    bool public initialized;

    // ─── Events ───────────────────────────────────────────────────────

    event ImageUpdateSubmitted(bytes32 indexed updateId, bytes32 pcr0, bytes32 pcr1, bytes32 pcr2, uint256 executeAfter);
    event ImageUpdateFinalized(bytes32 indexed updateId, bytes32 pcr0, bytes32 pcr1, bytes32 pcr2);
    event ImageUpdateRevoked(bytes32 indexed updateId, address revokedBy);
    event NodeAttested(address indexed node, bytes32 pcr0, bool matches);
    event NodeRegistered(address indexed node);

    // ─── Errors ───────────────────────────────────────────────────────

    error AlreadyInitialized();
    error NotOwner();
    error NotGuardian();
    error NotOwnerOrGuardian();
    error UpdateNotFound(bytes32 updateId);
    error UpdateAlreadyExists(bytes32 updateId);
    error TimelockNotReady(bytes32 updateId, uint256 readyAt);
    error ZeroAddress();

    // ─── Init ─────────────────────────────────────────────────────────

    function initialize(
        address _owner,
        address _guardian,
        uint256 _timelockDuration,
        bytes32 _pcr0,
        bytes32 _pcr1,
        bytes32 _pcr2
    ) external {
        if (initialized) revert AlreadyInitialized();
        if (_owner == address(0)) revert ZeroAddress();
        if (_guardian == address(0)) revert ZeroAddress();

        owner = _owner;
        guardian = _guardian;
        timelockDuration = _timelockDuration;
        approvedPCR0 = _pcr0;
        approvedPCR1 = _pcr1;
        approvedPCR2 = _pcr2;
        imageUpdatedAt = block.timestamp;
        initialized = true;
    }

    // ─── Public Verification ──────────────────────────────────────────

    /// @notice Anyone can verify if PCR values match the approved enclave image.
    ///         Call this with values from a node's attestation document.
    function verifyAttestation(
        bytes32 pcr0,
        bytes32 pcr1,
        bytes32 pcr2
    ) external view returns (bool matches) {
        return pcr0 == approvedPCR0 && pcr1 == approvedPCR1 && pcr2 == approvedPCR2;
    }

    /// @notice Nodes (or anyone) can submit attestation for on-chain record.
    ///         Creates a permanent, verifiable record that a node was checked.
    function recordAttestation(
        address node,
        bytes32 pcr0,
        bytes32 pcr1,
        bytes32 pcr2
    ) external {
        bool matches = pcr0 == approvedPCR0 && pcr1 == approvedPCR1 && pcr2 == approvedPCR2;

        // Track new nodes
        if (nodeAttestations[node].attestedAt == 0) {
            registeredNodes.push(node);
            emit NodeRegistered(node);
        }

        nodeAttestations[node] = NodeAttestation({
            pcr0: pcr0,
            pcr1: pcr1,
            pcr2: pcr2,
            attestedAt: block.timestamp,
            matches: matches
        });

        emit NodeAttested(node, pcr0, matches);
    }

    // ─── Governance: Submit Image Update ──────────────────────────────

    /// @notice Owner proposes a new approved enclave image. Enters timelock.
    function submitImageUpdate(
        bytes32 updateId,
        bytes32 pcr0,
        bytes32 pcr1,
        bytes32 pcr2
    ) external {
        if (msg.sender != owner) revert NotOwner();
        if (pendingUpdates[updateId].exists) revert UpdateAlreadyExists(updateId);

        uint256 executeAfter = block.timestamp + timelockDuration;
        pendingUpdates[updateId] = PendingUpdate({
            pcr0: pcr0,
            pcr1: pcr1,
            pcr2: pcr2,
            executeAfter: executeAfter,
            exists: true
        });

        emit ImageUpdateSubmitted(updateId, pcr0, pcr1, pcr2, executeAfter);
    }

    /// @notice Finalize an image update after timelock expires.
    function finalizeImageUpdate(bytes32 updateId) external {
        PendingUpdate storage update = pendingUpdates[updateId];
        if (!update.exists) revert UpdateNotFound(updateId);
        if (block.timestamp < update.executeAfter) {
            revert TimelockNotReady(updateId, update.executeAfter);
        }

        approvedPCR0 = update.pcr0;
        approvedPCR1 = update.pcr1;
        approvedPCR2 = update.pcr2;
        imageUpdatedAt = block.timestamp;

        delete pendingUpdates[updateId];
        emit ImageUpdateFinalized(updateId, approvedPCR0, approvedPCR1, approvedPCR2);
    }

    /// @notice Guardian or owner revokes a pending image update.
    function revokeImageUpdate(bytes32 updateId) external {
        if (msg.sender != guardian && msg.sender != owner) revert NotOwnerOrGuardian();
        if (!pendingUpdates[updateId].exists) revert UpdateNotFound(updateId);

        delete pendingUpdates[updateId];
        emit ImageUpdateRevoked(updateId, msg.sender);
    }

    // ─── Views ────────────────────────────────────────────────────────

    /// @notice Get the current approved image as a tuple.
    function approvedImage() external view returns (bytes32, bytes32, bytes32, uint256) {
        return (approvedPCR0, approvedPCR1, approvedPCR2, imageUpdatedAt);
    }

    /// @notice Get count of registered nodes.
    function nodeCount() external view returns (uint256) {
        return registeredNodes.length;
    }

    /// @notice Check if all registered nodes have matching attestations.
    function allNodesCompliant() external view returns (bool) {
        for (uint256 i = 0; i < registeredNodes.length; i++) {
            if (!nodeAttestations[registeredNodes[i]].matches) return false;
        }
        return registeredNodes.length > 0;
    }
}
