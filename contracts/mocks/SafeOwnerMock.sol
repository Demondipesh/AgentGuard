// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

contract SafeOwnerMock {
    address[] private _owners;
    uint256 private immutable _threshold;
    address private immutable _executor;

    error UnauthorizedExecutor(address caller);

    constructor(
        address[] memory owners_,
        uint256 threshold_,
        address executor_
    ) {
        _owners = owners_;
        _threshold = threshold_;
        _executor = executor_;
    }

    function getOwners() external view returns (address[] memory) {
        return _owners;
    }

    function getThreshold() external view returns (uint256) {
        return _threshold;
    }

    function execute(address target, bytes calldata data)
        external
        returns (bytes memory result)
    {
        if (msg.sender != _executor) revert UnauthorizedExecutor(msg.sender);

        (bool success, bytes memory returnData) = target.call(data);
        if (!success) {
            assembly {
                revert(add(returnData, 0x20), mload(returnData))
            }
        }
        return returnData;
    }
}
