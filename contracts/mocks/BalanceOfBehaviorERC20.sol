// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";

contract BalanceOfBehaviorERC20 is ERC20 {
    enum FailureMode {
        None,
        Revert,
        Malformed
    }

    FailureMode public failureMode;
    FailureMode private _failureAfterTransfer;

    constructor() ERC20("Balance Behavior Test Token", "BBT") {}

    function mint(address account, uint256 amount) external {
        _mint(account, amount);
    }

    function setFailureAfterTransfer(FailureMode mode) external {
        _failureAfterTransfer = mode;
    }

    function balanceOf(address account)
        public
        view
        override
        returns (uint256)
    {
        if (failureMode == FailureMode.Revert) {
            revert("balanceOf unavailable");
        }
        if (failureMode == FailureMode.Malformed) {
            assembly {
                return(0, 0)
            }
        }
        return super.balanceOf(account);
    }

    function _update(address from, address to, uint256 amount)
        internal
        override
    {
        super._update(from, to, amount);
        if (from != address(0) && to != address(0)) {
            failureMode = _failureAfterTransfer;
        }
    }
}
