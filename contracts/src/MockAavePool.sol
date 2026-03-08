// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/// @title MockAavePool
/// @notice Simulates an Aave-like lending pool for testing MPC asset deployment.
///         Accepts deposits (supply) and returns them (withdraw) with mock yield.
contract MockAavePool {
    mapping(address => mapping(address => uint256)) public deposits; // user => token => amount
    uint256 public yieldBps = 100; // 1% mock yield on withdraw

    event Supply(address indexed user, address indexed token, uint256 amount);
    event Withdraw(address indexed user, address indexed token, uint256 amount, uint256 yield);

    function supply(address token, uint256 amount) external {
        // Pull tokens from caller
        (bool ok, bytes memory ret) = token.call(
            abi.encodeWithSignature("transferFrom(address,address,uint256)", msg.sender, address(this), amount)
        );
        require(ok && (ret.length == 0 || abi.decode(ret, (bool))), "Transfer failed");

        deposits[msg.sender][token] += amount;
        emit Supply(msg.sender, token, amount);
    }

    function withdraw(address token, uint256 amount) external {
        require(deposits[msg.sender][token] >= amount, "Insufficient deposit");
        deposits[msg.sender][token] -= amount;

        // Add mock yield
        uint256 yield_ = (amount * yieldBps) / 10000;
        uint256 total = amount + yield_;

        // Mint yield to self first (mock - in real Aave, yield accrues)
        (bool ok1,) = token.call(abi.encodeWithSignature("mint(address,uint256)", address(this), yield_));
        // mint might not exist on real tokens, that's fine for mock
        if (!ok1) {
            total = amount; // no yield if can't mint
        }

        // Transfer back to caller
        (bool ok2,) = token.call(
            abi.encodeWithSignature("transfer(address,uint256)", msg.sender, total)
        );
        require(ok2, "Withdraw transfer failed");

        emit Withdraw(msg.sender, token, amount, yield_);
    }

    function balanceOf(address user, address token) external view returns (uint256) {
        return deposits[user][token];
    }
}
