// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";

contract RecipientFeeERC20 is ERC20 {
    uint256 public constant FEE_BPS = 1_000;
    address public constant FEE_RECIPIENT =
        0x000000000000000000000000000000000000dEaD;

    constructor() ERC20("Recipient Fee Test Token", "RFT") {}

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

        uint256 fee = (amount * FEE_BPS) / 10_000;
        super._update(from, to, amount - fee);
        if (fee > 0) super._update(from, FEE_RECIPIENT, fee);
    }
}
