// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";

contract ReentrantERC20 is ERC20 {
    address public vault;
    address public attackRecipient;
    bool public reentryAttempted;
    bytes4 public reentryError;

    constructor() ERC20("Reentrant Test Token", "RTT") {}

    function mint(address account, uint256 amount) external {
        _mint(account, amount);
    }

    function configureReentry(address vaultAddress, address recipient) external {
        vault = vaultAddress;
        attackRecipient = recipient;
    }

    function _update(address from, address to, uint256 amount) internal override {
        if (from == vault && vault != address(0) && !reentryAttempted) {
            reentryAttempted = true;
            (bool success, bytes memory returnData) = vault.call(
                abi.encodeWithSignature(
                    "transferToken(address,address,uint256,uint256)",
                    address(this),
                    attackRecipient,
                    1,
                    1
                )
            );
            if (!success && returnData.length >= 4) {
                bytes4 selector;
                assembly {
                    selector := mload(add(returnData, 32))
                }
                reentryError = selector;
            }
        }

        super._update(from, to, amount);
    }
}
