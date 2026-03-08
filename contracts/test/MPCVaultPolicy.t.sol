// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Test} from "forge-std/Test.sol";
import {MPCVaultPolicy} from "../src/MPCVaultPolicy.sol";

/// @dev Mock ERC20 for testing token operations
contract MockERC20 {
    mapping(address => uint256) public balanceOf;
    mapping(address => mapping(address => uint256)) public allowance;

    function mint(address to, uint256 amount) external {
        balanceOf[to] += amount;
    }

    function transfer(address to, uint256 amount) external returns (bool) {
        balanceOf[msg.sender] -= amount;
        balanceOf[to] += amount;
        return true;
    }

    function approve(address spender, uint256 amount) external returns (bool) {
        allowance[msg.sender][spender] = amount;
        return true;
    }
}

/// @dev Mock DeFi protocol
contract MockProtocol {
    uint256 public lastSupplyAmount;
    address public lastSupplyToken;

    function supply(address token, uint256 amount) external payable {
        lastSupplyAmount = amount;
        lastSupplyToken = token;
    }

    function withdraw(address token, uint256 amount) external {
        lastSupplyAmount = 0;
        lastSupplyToken = token;
    }

    function dangerousFunction() external {
        // Should be blocked by policy
    }
}

contract MPCVaultPolicyTest is Test {
    MPCVaultPolicy public policy;
    MockERC20 public usdc;
    MockProtocol public aave;
    address public ownerAddr = makeAddr("owner");
    address public guardianAddr = makeAddr("guardian");
    address public vault = makeAddr("vault");
    address public mpcWallet;

    bytes4 public supplySelector;
    bytes4 public withdrawSelector;

    function setUp() public {
        policy = new MPCVaultPolicy();
        mpcWallet = address(policy);

        usdc = new MockERC20();
        aave = new MockProtocol();

        supplySelector = MockProtocol.supply.selector;
        withdrawSelector = MockProtocol.withdraw.selector;

        // Build initial protocol/selector/token arrays
        address[] memory protocols = new address[](1);
        protocols[0] = address(aave);

        bytes4[][] memory selectors = new bytes4[][](1);
        selectors[0] = new bytes4[](2);
        selectors[0][0] = supplySelector;
        selectors[0][1] = withdrawSelector;

        address[] memory tokens = new address[](1);
        tokens[0] = address(usdc);

        policy.initialize(MPCVaultPolicy.InitParams({
            owner: ownerAddr,
            guardian: guardianAddr,
            vaultAddress: vault,
            maxTxValue: 10 ether,
            dailyLimit: 100 ether,
            timelockDuration: 1 hours,
            protocols: protocols,
            protocolSelectors: selectors,
            tokens: tokens
        }));
    }

    // ─── Initialization ─────────────────────────────────────────────

    function test_initialize() public view {
        assertEq(policy.owner(), ownerAddr);
        assertEq(policy.guardian(), guardianAddr);
        assertEq(policy.vaultAddress(), vault);
        assertEq(policy.maxTransactionValue(), 10 ether);
        assertEq(policy.dailySpendLimit(), 100 ether);
        assertEq(policy.timelockDuration(), 1 hours);
        assertTrue(policy.initialized());
        // Vault auto-approved
        assertTrue(policy.approvedProtocols(vault));
        // Initial protocol + functions approved
        assertTrue(policy.approvedProtocols(address(aave)));
        assertTrue(policy.approvedFunctions(address(aave), supplySelector));
        assertTrue(policy.approvedFunctions(address(aave), withdrawSelector));
        // Initial token approved
        assertTrue(policy.approvedTokens(address(usdc)));
    }

    function test_cannotReinitialize() public {
        vm.expectRevert(MPCVaultPolicy.AlreadyInitialized.selector);
        policy.initialize(_emptyParams(ownerAddr, guardianAddr, vault, 1 hours));
    }

    function test_initialize_revertZeroOwner() public {
        MPCVaultPolicy p2 = new MPCVaultPolicy();
        vm.expectRevert(MPCVaultPolicy.ZeroAddress.selector);
        p2.initialize(_emptyParams(address(0), guardianAddr, vault, 1 hours));
    }

    function test_initialize_revertTimelockTooShort() public {
        MPCVaultPolicy p2 = new MPCVaultPolicy();
        vm.expectRevert(abi.encodeWithSelector(MPCVaultPolicy.TimelockTooShort.selector, 30 minutes));
        p2.initialize(_emptyParams(ownerAddr, guardianAddr, vault, 30 minutes));
    }

    // ─── Execution (onlySelf) ────────────────────────────────────────

    function test_execute_approvedCall() public {
        bytes memory callData = abi.encodeWithSelector(supplySelector, address(usdc), 1000);
        vm.prank(mpcWallet);
        policy.execute(address(aave), callData, 0);
        assertEq(aave.lastSupplyAmount(), 1000);
    }

    function test_execute_revertNotSelf() public {
        bytes memory callData = abi.encodeWithSelector(supplySelector, address(usdc), 1000);
        vm.prank(ownerAddr);
        vm.expectRevert(MPCVaultPolicy.OnlyTimelock.selector);
        policy.execute(address(aave), callData, 0);
    }

    function test_execute_revertProtocolNotApproved() public {
        address badTarget = makeAddr("bad");
        bytes memory callData = abi.encodeWithSelector(supplySelector, address(usdc), 1000);
        vm.prank(mpcWallet);
        vm.expectRevert(abi.encodeWithSelector(MPCVaultPolicy.ProtocolNotApproved.selector, badTarget));
        policy.execute(badTarget, callData, 0);
    }

    function test_execute_revertFunctionNotApproved() public {
        bytes memory callData = abi.encodeWithSelector(MockProtocol.dangerousFunction.selector);
        vm.prank(mpcWallet);
        vm.expectRevert(
            abi.encodeWithSelector(
                MPCVaultPolicy.FunctionNotApproved.selector,
                address(aave),
                MockProtocol.dangerousFunction.selector
            )
        );
        policy.execute(address(aave), callData, 0);
    }

    function test_execute_revertExceedsTransactionLimit() public {
        vm.deal(mpcWallet, 20 ether);
        bytes memory callData = abi.encodeWithSelector(supplySelector, address(usdc), 1000);
        vm.prank(mpcWallet);
        vm.expectRevert(
            abi.encodeWithSelector(MPCVaultPolicy.ExceedsTransactionLimit.selector, 15 ether, 10 ether)
        );
        policy.execute(address(aave), callData, 15 ether);
    }

    function test_execute_revertExceedsDailyLimit() public {
        // First, change limits via timelock: high tx limit, low daily
        _finalizeChange(
            keccak256("set-limits"),
            abi.encodeWithSelector(MPCVaultPolicy.setLimits.selector, 50 ether, 20 ether)
        );

        vm.deal(mpcWallet, 100 ether);
        bytes memory callData = abi.encodeWithSelector(supplySelector, address(usdc), 1000);

        // First call: 15 ether (ok)
        vm.prank(mpcWallet);
        policy.execute(address(aave), callData, 15 ether);

        // Second call: 10 ether (would exceed 20 daily limit)
        vm.prank(mpcWallet);
        vm.expectRevert(
            abi.encodeWithSelector(MPCVaultPolicy.ExceedsDailyLimit.selector, 25 ether, 20 ether)
        );
        policy.execute(address(aave), callData, 10 ether);
    }

    function test_dailySpend_resetsAfterDay() public {
        _finalizeChange(
            keccak256("set-limits-2"),
            abi.encodeWithSelector(MPCVaultPolicy.setLimits.selector, 50 ether, 20 ether)
        );

        vm.deal(mpcWallet, 100 ether);
        bytes memory callData = abi.encodeWithSelector(supplySelector, address(usdc), 1000);

        vm.prank(mpcWallet);
        policy.execute(address(aave), callData, 15 ether);

        vm.warp(block.timestamp + 1 days);

        vm.prank(mpcWallet);
        policy.execute(address(aave), callData, 15 ether);
    }

    // ─── Timelock: Submit / Finalize / Revoke ─────────────────────────

    function test_submitChange() public {
        bytes32 changeId = keccak256("test-change");
        bytes memory changeData = abi.encodeWithSelector(
            MPCVaultPolicy.setProtocolApproval.selector, makeAddr("newProto"), true
        );

        vm.prank(ownerAddr);
        policy.submitChange(changeId, changeData);

        (,uint256 executeAfter, bool exists) = policy.pendingChanges(changeId);
        assertTrue(exists);
        assertEq(executeAfter, block.timestamp + 1 hours);
    }

    function test_submitChange_revertNotOwner() public {
        vm.prank(guardianAddr);
        vm.expectRevert(MPCVaultPolicy.NotOwner.selector);
        policy.submitChange(keccak256("x"), "");
    }

    function test_submitChange_revertAlreadyExists() public {
        bytes32 changeId = keccak256("dup");
        vm.startPrank(ownerAddr);
        policy.submitChange(changeId, "");
        vm.expectRevert(abi.encodeWithSelector(MPCVaultPolicy.ChangeAlreadyExists.selector, changeId));
        policy.submitChange(changeId, "");
        vm.stopPrank();
    }

    function test_finalizeChange_success() public {
        address newProto = makeAddr("newProto");
        bytes32 changeId = keccak256("add-proto");
        bytes memory changeData = abi.encodeWithSelector(
            MPCVaultPolicy.setProtocolApproval.selector, newProto, true
        );

        vm.prank(ownerAddr);
        policy.submitChange(changeId, changeData);

        // Cannot finalize before timelock
        vm.expectRevert();
        policy.finalizeChange(changeId);

        // Warp past timelock
        vm.warp(block.timestamp + 1 hours + 1);
        policy.finalizeChange(changeId);

        assertTrue(policy.approvedProtocols(newProto));
    }

    function test_finalizeChange_revertNotReady() public {
        bytes32 changeId = keccak256("not-ready");
        vm.prank(ownerAddr);
        policy.submitChange(changeId, abi.encodeWithSelector(MPCVaultPolicy.setProtocolApproval.selector, makeAddr("x"), true));

        vm.expectRevert(
            abi.encodeWithSelector(MPCVaultPolicy.TimelockNotReady.selector, changeId, block.timestamp + 1 hours)
        );
        policy.finalizeChange(changeId);
    }

    function test_finalizeChange_anyoneCanCall() public {
        bytes32 changeId = keccak256("anyone");
        vm.prank(ownerAddr);
        policy.submitChange(changeId, abi.encodeWithSelector(MPCVaultPolicy.setProtocolApproval.selector, makeAddr("y"), true));

        vm.warp(block.timestamp + 1 hours + 1);

        // Random address can finalize
        vm.prank(makeAddr("random"));
        policy.finalizeChange(changeId);

        assertTrue(policy.approvedProtocols(makeAddr("y")));
    }

    function test_revokeChange_byGuardian() public {
        bytes32 changeId = keccak256("revoke-test");
        vm.prank(ownerAddr);
        policy.submitChange(changeId, "");

        vm.prank(guardianAddr);
        policy.revokeChange(changeId);

        (,,bool exists) = policy.pendingChanges(changeId);
        assertFalse(exists);
    }

    function test_revokeChange_byOwner() public {
        bytes32 changeId = keccak256("owner-cancel");
        vm.prank(ownerAddr);
        policy.submitChange(changeId, "");

        vm.prank(ownerAddr);
        policy.revokeChange(changeId);

        (,,bool exists) = policy.pendingChanges(changeId);
        assertFalse(exists);
    }

    function test_revokeChange_revertNotOwnerOrGuardian() public {
        bytes32 changeId = keccak256("bad-revoke");
        vm.prank(ownerAddr);
        policy.submitChange(changeId, "");

        vm.prank(makeAddr("random"));
        vm.expectRevert(MPCVaultPolicy.NotOwnerOrGuardian.selector);
        policy.revokeChange(changeId);
    }

    function test_revokeChange_revertNotFound() public {
        vm.prank(guardianAddr);
        vm.expectRevert(abi.encodeWithSelector(MPCVaultPolicy.ChangeNotFound.selector, keccak256("nope")));
        policy.revokeChange(keccak256("nope"));
    }

    // ─── Policy setters only via timelock ─────────────────────────────

    function test_setProtocolApproval_revertDirectCall() public {
        vm.prank(ownerAddr);
        vm.expectRevert(MPCVaultPolicy.OnlyTimelock.selector);
        policy.setProtocolApproval(address(aave), false);
    }

    function test_setFunctionApproval_viaTimelock() public {
        bytes4 newSelector = bytes4(keccak256("newFunc()"));
        _finalizeChange(
            keccak256("add-func"),
            abi.encodeWithSelector(MPCVaultPolicy.setFunctionApproval.selector, address(aave), newSelector, true)
        );
        assertTrue(policy.approvedFunctions(address(aave), newSelector));
    }

    function test_setTokenApproval_viaTimelock() public {
        address newToken = makeAddr("newToken");
        _finalizeChange(
            keccak256("add-token"),
            abi.encodeWithSelector(MPCVaultPolicy.setTokenApproval.selector, newToken, true)
        );
        assertTrue(policy.approvedTokens(newToken));
    }

    function test_setLimits_viaTimelock() public {
        _finalizeChange(
            keccak256("new-limits"),
            abi.encodeWithSelector(MPCVaultPolicy.setLimits.selector, 5 ether, 50 ether)
        );
        assertEq(policy.maxTransactionValue(), 5 ether);
        assertEq(policy.dailySpendLimit(), 50 ether);
    }

    function test_transferOwnership_viaTimelock() public {
        address newOwner = makeAddr("newOwner");
        _finalizeChange(
            keccak256("new-owner"),
            abi.encodeWithSelector(MPCVaultPolicy.transferOwnership.selector, newOwner)
        );
        assertEq(policy.owner(), newOwner);
    }

    function test_transferGuardian_viaTimelock() public {
        address newGuardian = makeAddr("newGuardian");
        _finalizeChange(
            keccak256("new-guardian"),
            abi.encodeWithSelector(MPCVaultPolicy.transferGuardian.selector, newGuardian)
        );
        assertEq(policy.guardian(), newGuardian);
    }

    function test_setTimelockDuration_viaTimelock() public {
        _finalizeChange(
            keccak256("new-timelock"),
            abi.encodeWithSelector(MPCVaultPolicy.setTimelockDuration.selector, 2 hours)
        );
        assertEq(policy.timelockDuration(), 2 hours);
    }

    // ─── canExecute view ─────────────────────────────────────────────

    function test_canExecute() public {
        bytes memory callData = abi.encodeWithSelector(supplySelector, address(usdc), 1000);
        assertTrue(policy.canExecute(address(aave), callData, 0));
        address badAddr = makeAddr("bad");
        assertFalse(policy.canExecute(badAddr, callData, 0));
    }

    // ─── Vault auto-approved ─────────────────────────────────────────

    function test_vaultIsAutoApproved() public view {
        assertTrue(policy.approvedProtocols(vault));
    }

    // ─── Receive ETH ─────────────────────────────────────────────────

    function test_receiveETH() public {
        vm.deal(address(this), 1 ether);
        (bool ok,) = address(policy).call{value: 1 ether}("");
        assertTrue(ok);
    }

    // ─── Helper ──────────────────────────────────────────────────────

    /// @dev Submit a change as owner, warp past timelock, and finalize
    function _finalizeChange(bytes32 changeId, bytes memory data) internal {
        vm.prank(ownerAddr);
        policy.submitChange(changeId, data);
        vm.warp(block.timestamp + 1 hours + 1);
        policy.finalizeChange(changeId);
    }

    /// @dev Build an InitParams struct with empty approval arrays
    function _emptyParams(
        address _owner, address _guardian, address _vault, uint256 _timelock
    ) internal pure returns (MPCVaultPolicy.InitParams memory) {
        address[] memory protocols = new address[](0);
        bytes4[][] memory selectors = new bytes4[][](0);
        address[] memory tokens = new address[](0);
        return MPCVaultPolicy.InitParams({
            owner: _owner,
            guardian: _guardian,
            vaultAddress: _vault,
            maxTxValue: 1,
            dailyLimit: 1,
            timelockDuration: _timelock,
            protocols: protocols,
            protocolSelectors: selectors,
            tokens: tokens
        });
    }
}
