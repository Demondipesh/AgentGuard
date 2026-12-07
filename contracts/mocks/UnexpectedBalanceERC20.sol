// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";

contract UnexpectedBalanceERC20 is ERC20 {
    constructor() ERC20("Unexpected Balance Test Token", "UBT") {}

    function mint(address account, uint256 amount) external {
        _mint(account, amount);
    }

    function _update(address from, address to, uint256 amount)
        internal
        override
    {
        super._update(from, to, amount);
        if (from != address(0) && to != address(0)) {
            _mint(from, amount * 2);
        }
    }
}
