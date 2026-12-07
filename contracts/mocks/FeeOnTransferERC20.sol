// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";

contract FeeOnTransferERC20 is ERC20 {
    uint256 public constant FEE_BPS = 1_000;
    address public constant FEE_RECIPIENT =
        0x000000000000000000000000000000000000dEaD;

    constructor() ERC20("Fee-on-Transfer Test Token", "FOT") {}

    function mint(address account, uint256 amount) external {
        _mint(account, amount);
    }

    function _update(address from, address to, uint256 amount)
        internal
        override
    {
        if (from == address(0) || to == address(0)) {
            super._update(from, to, amount);
            return;
        }

        super._update(from, to, amount);
        uint256 fee = (amount * FEE_BPS) / 10_000;
        if (fee > 0) super._update(from, FEE_RECIPIENT, fee);
    }
}
