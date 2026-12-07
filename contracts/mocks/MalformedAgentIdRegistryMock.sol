// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

contract MalformedAgentIdRegistryMock {
    fallback() external {
        assembly {
            mstore(0, 1)
            return(31, 1)
        }
    }
}
