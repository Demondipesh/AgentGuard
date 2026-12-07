// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

contract AgentIdRegistryMock {
    mapping(address account => uint256 balance) private _balances;
    bool public shouldRevert;

    function setBalance(address account, uint256 balance) external {
        _balances[account] = balance;
    }

    function setShouldRevert(bool value) external {
        shouldRevert = value;
    }

    function balanceOf(address account) external view returns (uint256) {
        if (shouldRevert) revert("registry unavailable");
        return _balances[account];
    }
}
