// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";

interface ISafeOwner {
    function getOwners() external view returns (address[] memory);
    function getThreshold() external view returns (uint256);
}

contract AgentGuardV2ExecutionVault is ReentrancyGuard {
    using SafeERC20 for IERC20;

    address public constant AGENT_ID_REGISTRY =
        0x60B9262456dE011F7d15a54CdD8c48bAaa8B022F;
    uint256 public constant MAINNET_CHAIN_ID = 56;
    uint256 public constant MAX_SESSION_DURATION = 90 days;

    error InvalidAddress();
    error InvalidSafeOwner();
    error WrongChain(uint256 actualChainId);
    error RegistryUnavailable();
    error UnauthorizedOwner(address caller);
    error UnauthorizedAgent(address caller);
    error InvalidAgentId(address agent);
    error AgentIdStillOwned(address agent);
    error SessionInactive();
    error SessionAlreadyActive();
    error SessionIdMismatch(uint256 expected, uint256 current);
    error SessionExpired(uint256 expiration);
    error InvalidSessionExpiration();
    error SessionDurationExceeded(uint256 maximumDuration);
    error InvalidAmount();
    error InvalidSpendingLimit();
    error InvalidToken(address token);
    error TokenNotAllowed(address token);
    error SpendingLimitExceeded(uint256 limit, uint256 spent, uint256 requested);
    error ActualDebitExceedsRemaining(uint256 remaining, uint256 actualDebit);
    error UnexpectedVaultBalanceIncrease(
        uint256 balanceBefore,
        uint256 balanceAfter
    );
    error UnexpectedRecipientBalanceDecrease(
        uint256 balanceBefore,
        uint256 balanceAfter
    );
    error RecipientAmountMismatch(uint256 expected, uint256 received);
    error InvalidRecipient(address recipient);
    error RecipientNotAllowed(address recipient);

    address public immutable owner;
    address public authorizedAgent;
    bool public permissionActive;
    uint256 public permissionExpiresAt;
    uint256 public sessionId;

    mapping(address token => bool allowed) public tokenAllowed;
    mapping(address token => uint256 limit) public maxSpendingLimit;
    mapping(address recipient => bool allowed) public recipientAllowed;
    mapping(uint256 session => mapping(address token => uint256 amount))
        private _spendingBySession;

    event VaultInitialized(address indexed owner, address indexed registry);
    event AgentSessionAuthorized(
        address indexed agent,
        uint256 indexed sessionId,
        uint256 expiresAt
    );
    event AgentSessionRevoked(
        address indexed agent,
        uint256 indexed sessionId,
        bool emergency
    );
    event AgentSessionInvalidated(
        address indexed agent,
        uint256 indexed invalidatedSessionId,
        uint256 indexed invalidationGeneration
    );
    event TokenAllowlistUpdated(address indexed token, bool allowed);
    event TokenSpendingLimitUpdated(
        address indexed token,
        uint256 previousLimit,
        uint256 newLimit
    );
    event RecipientAllowlistUpdated(address indexed recipient, bool allowed);
    /// @dev `amount` is requested; `totalSpent` is cumulative actual vault debit.
    event AgentTransferExecuted(
        address indexed agent,
        address indexed token,
        address indexed recipient,
        uint256 amount,
        uint256 totalSpent,
        uint256 sessionId
    );
    event OwnerRecoveryExecuted(
        address indexed token,
        address indexed recipient,
        uint256 amount
    );

    modifier onlyOwner() {
        if (msg.sender != owner) revert UnauthorizedOwner(msg.sender);
        _;
    }

    constructor(address safeOwner) {
        if (block.chainid != MAINNET_CHAIN_ID) {
            revert WrongChain(block.chainid);
        }
        if (safeOwner == address(0)) revert InvalidAddress();
        if (safeOwner == address(this) || safeOwner.code.length == 0) {
            revert InvalidSafeOwner();
        }
        if (AGENT_ID_REGISTRY.code.length == 0) revert RegistryUnavailable();
        _validateSafeOwner(safeOwner);

        owner = safeOwner;
        emit VaultInitialized(safeOwner, AGENT_ID_REGISTRY);
    }

    function authorizeAgent(address agent, uint256 expiresAt) external onlyOwner {
        if (agent == address(0) || agent == address(this)) revert InvalidAddress();
        if (permissionActive) revert SessionAlreadyActive();
        _validateExpiration(expiresAt);
        if (!_hasAgentId(agent)) revert InvalidAgentId(agent);

        uint256 newSessionId = sessionId + 1;
        sessionId = newSessionId;
        authorizedAgent = agent;
        permissionExpiresAt = expiresAt;
        permissionActive = true;

        emit AgentSessionAuthorized(agent, newSessionId, expiresAt);
    }

    function revokeAgent() external onlyOwner {
        _revokeAgent(false);
    }

    function emergencyRevokeAgent() external onlyOwner {
        _revokeAgent(true);
    }

    function invalidateAgentSession() external {
        if (!permissionActive || authorizedAgent == address(0)) {
            revert SessionInactive();
        }

        address agent = authorizedAgent;
        if (_hasAgentId(agent)) revert AgentIdStillOwned(agent);

        uint256 invalidatedSessionId = sessionId;
        uint256 invalidationGeneration = sessionId + 1;

        sessionId = invalidationGeneration;
        permissionActive = false;
        authorizedAgent = address(0);
        permissionExpiresAt = 0;

        emit AgentSessionInvalidated(
            agent,
            invalidatedSessionId,
            invalidationGeneration
        );
    }

    function setTokenAllowed(address token, bool allowed) external onlyOwner {
        if (token == address(0)) revert InvalidAddress();
        if (allowed && token.code.length == 0) revert InvalidToken(token);
        if (tokenAllowed[token] == allowed) return;

        tokenAllowed[token] = allowed;
        emit TokenAllowlistUpdated(token, allowed);
    }

    function setTokenSpendingLimit(address token, uint256 newLimit)
        external
        onlyOwner
    {
        if (token == address(0)) revert InvalidAddress();
        if (token.code.length == 0) revert InvalidToken(token);
        if (newLimit == 0) revert InvalidSpendingLimit();

        uint256 previousLimit = maxSpendingLimit[token];
        if (previousLimit == newLimit) return;

        maxSpendingLimit[token] = newLimit;
        emit TokenSpendingLimitUpdated(token, previousLimit, newLimit);
    }

    function setRecipientAllowed(address recipient, bool allowed)
        external
        onlyOwner
    {
        _validateRecipientAddress(recipient);
        if (recipientAllowed[recipient] == allowed) return;

        recipientAllowed[recipient] = allowed;
        emit RecipientAllowlistUpdated(recipient, allowed);
    }

    function transferToken(
        address token,
        address recipient,
        uint256 amount,
        uint256 expectedSessionId
    ) external nonReentrant {
        if (msg.sender != authorizedAgent) {
            revert UnauthorizedAgent(msg.sender);
        }
        if (expectedSessionId != sessionId) {
            revert SessionIdMismatch(expectedSessionId, sessionId);
        }
        if (!permissionActive) revert SessionInactive();
        if (block.timestamp >= permissionExpiresAt) {
            revert SessionExpired(permissionExpiresAt);
        }
        if (!_hasAgentId(msg.sender)) revert InvalidAgentId(msg.sender);
        if (token == address(0) || amount == 0) revert InvalidAmount();
        if (token.code.length == 0) revert InvalidToken(token);
        _validateRecipientAddress(recipient);
        if (!tokenAllowed[token]) revert TokenNotAllowed(token);
        if (!recipientAllowed[recipient]) revert RecipientNotAllowed(recipient);

        uint256 limit = maxSpendingLimit[token];
        uint256 spent = _spendingBySession[sessionId][token];
        if (limit == 0 || spent > limit) {
            revert SpendingLimitExceeded(limit, spent, amount);
        }
        uint256 remaining = limit - spent;
        if (amount > remaining) {
            revert SpendingLimitExceeded(limit, spent, amount);
        }

        uint256 actualDebit =
            _safeTransferAndMeasure(token, recipient, amount, remaining);
        uint256 newSpent = spent + actualDebit;
        _spendingBySession[sessionId][token] = newSpent;

        emit AgentTransferExecuted(
            msg.sender,
            token,
            recipient,
            amount,
            newSpent,
            sessionId
        );
    }

    function _safeTransferAndMeasure(
        address token,
        address recipient,
        uint256 amount,
        uint256 remaining
    ) private returns (uint256 actualDebit) {
        IERC20 erc20 = IERC20(token);
        uint256 recipientBalanceBefore = erc20.balanceOf(recipient);
        uint256 vaultBalanceBefore = erc20.balanceOf(address(this));
        erc20.safeTransfer(recipient, amount);
        uint256 vaultBalanceAfter = erc20.balanceOf(address(this));
        uint256 recipientBalanceAfter = erc20.balanceOf(recipient);

        if (vaultBalanceAfter > vaultBalanceBefore) {
            revert UnexpectedVaultBalanceIncrease(
                vaultBalanceBefore,
                vaultBalanceAfter
            );
        }
        if (recipientBalanceAfter < recipientBalanceBefore) {
            revert UnexpectedRecipientBalanceDecrease(
                recipientBalanceBefore,
                recipientBalanceAfter
            );
        }

        actualDebit = vaultBalanceBefore - vaultBalanceAfter;
        uint256 actualReceived = recipientBalanceAfter - recipientBalanceBefore;
        if (actualDebit > remaining) {
            revert ActualDebitExceedsRemaining(remaining, actualDebit);
        }
        if (actualReceived != amount) {
            revert RecipientAmountMismatch(amount, actualReceived);
        }
    }

    function recoverToken(
        address token,
        address recipient,
        uint256 amount
    ) external onlyOwner nonReentrant {
        if (token == address(0) || amount == 0) revert InvalidAmount();
        if (token.code.length == 0) revert InvalidToken(token);
        _validateRecipientAddress(recipient);

        IERC20(token).safeTransfer(recipient, amount);
        emit OwnerRecoveryExecuted(token, recipient, amount);
    }

    function spendingUsed(address token) external view returns (uint256) {
        return _spendingBySession[sessionId][token];
    }

    function spendingUsedForSession(uint256 session, address token)
        external
        view
        returns (uint256)
    {
        return _spendingBySession[session][token];
    }

    function _validateSafeOwner(address safeOwner) private view {
        try ISafeOwner(safeOwner).getThreshold() returns (uint256 threshold) {
            if (threshold == 0) revert InvalidSafeOwner();
            try ISafeOwner(safeOwner).getOwners() returns (
                address[] memory safeOwners
            ) {
                if (threshold > safeOwners.length) revert InvalidSafeOwner();
            } catch {
                revert InvalidSafeOwner();
            }
        } catch {
            revert InvalidSafeOwner();
        }
    }

    function _validateExpiration(uint256 expiresAt) private view {
        if (expiresAt <= block.timestamp) revert InvalidSessionExpiration();
        if (expiresAt - block.timestamp > MAX_SESSION_DURATION) {
            revert SessionDurationExceeded(MAX_SESSION_DURATION);
        }
    }

    function _hasAgentId(address agent) private view returns (bool) {
        bytes memory callData = abi.encodeWithSelector(
            bytes4(keccak256("balanceOf(address)")),
            agent
        );
        bool success;
        uint256 returnSize;
        uint256 registryBalance;
        address registry = AGENT_ID_REGISTRY;

        assembly {
            let output := mload(0x40)
            mstore(0x40, add(output, 0x20))
            success := staticcall(
                gas(),
                registry,
                add(callData, 0x20),
                mload(callData),
                output,
                0x20
            )
            returnSize := returndatasize()
            registryBalance := mload(output)
        }

        if (!success || returnSize != 32) revert RegistryUnavailable();
        return registryBalance > 0;
    }

    function _validateRecipientAddress(address recipient) private view {
        if (recipient == address(0) || recipient == address(this)) {
            revert InvalidRecipient(recipient);
        }
    }

    function _revokeAgent(bool emergency) private {
        if (!permissionActive || authorizedAgent == address(0)) {
            revert SessionInactive();
        }

        address agent = authorizedAgent;
        uint256 revokedSessionId = sessionId;
        permissionActive = false;
        authorizedAgent = address(0);
        permissionExpiresAt = 0;

        emit AgentSessionRevoked(agent, revokedSessionId, emergency);
    }
}
