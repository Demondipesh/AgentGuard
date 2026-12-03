// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";

contract AgentGuardExecutionVault is ReentrancyGuard {
    using SafeERC20 for IERC20;

    error InvalidAddress();
    error UnauthorizedOwner(address caller);
    error UnauthorizedAgent(address caller);
    error PermissionInactive();
    error PermissionExpired(uint256 expiration);
    error SessionIdMismatch(uint256 expected, uint256 current);
    error InvalidAmount();
    error InvalidSpendingLimit();
    error InvalidSessionExpiration();
    error ExpiredSessionRequiresReauthorization();
    error NoAuthorizedAgent();
    error AgentAlreadyAuthorized();
    error TokenNotAllowed(address token);
    error TokenSpendingLimitNotConfigured(address token);
    error SpendingLimitExceeded(uint256 limit, uint256 spent, uint256 requested);

    address public immutable owner;
    address public authorizedAgent;
    bool public permissionActive;
    uint256 public permissionExpiresAt;
    uint256 public sessionId;

    mapping(address token => bool allowed) public tokenAllowed;
    mapping(address token => uint256 limit) public maxSpendingLimit;
    mapping(uint256 session => mapping(address token => uint256 amount))
        private _spendingBySession;

    event AgentAuthorized(address indexed agent, uint256 indexed sessionId);
    event AgentRevoked(
        address indexed agent,
        bool emergency,
        uint256 indexed sessionId
    );
    event SessionExpirationConfigured(
        uint256 permissionExpiresAt,
        uint256 indexed sessionId
    );
    event TokenAllowlistUpdated(address indexed token, bool allowed);
    event TokenSpendingLimitUpdated(
        address indexed token,
        uint256 maxSpendingLimit,
        uint256 indexed sessionId
    );
    event AgentTransferExecuted(
        address indexed agent,
        address indexed token,
        address indexed recipient,
        uint256 amount,
        uint256 totalSpent,
        uint256 sessionId
    );
    event OwnerWithdrawal(
        address indexed token,
        address indexed recipient,
        uint256 amount
    );

    modifier onlyOwner() {
        if (msg.sender != owner) revert UnauthorizedOwner(msg.sender);
        _;
    }

    constructor(address initialOwner) {
        if (initialOwner == address(0)) revert InvalidAddress();
        owner = initialOwner;
    }

    function authorizeAgent(address agent) external onlyOwner {
        if (agent == address(0)) revert InvalidAddress();
        if (permissionActive) revert AgentAlreadyAuthorized();
        if (
            permissionExpiresAt == 0 ||
            block.timestamp >= permissionExpiresAt
        ) {
            revert InvalidSessionExpiration();
        }

        authorizedAgent = agent;
        permissionActive = true;
        sessionId += 1;

        emit AgentAuthorized(agent, sessionId);
        _emitSessionExpirationConfigured();
    }

    function revokeAgent() external onlyOwner {
        _revokeAgent(false);
    }

    function emergencyRevokeAgent() external onlyOwner {
        _revokeAgent(true);
    }

    function configureTokenSpendingLimit(address token, uint256 newLimit)
        external
        onlyOwner
    {
        if (token == address(0)) revert InvalidAddress();
        if (newLimit == 0) revert InvalidSpendingLimit();

        maxSpendingLimit[token] = newLimit;
        emit TokenSpendingLimitUpdated(token, newLimit, sessionId);
    }

    function setTokenAllowed(address token, bool allowed) external onlyOwner {
        if (token == address(0)) revert InvalidAddress();

        tokenAllowed[token] = allowed;
        emit TokenAllowlistUpdated(token, allowed);
    }

    function configureSessionExpiration(uint256 newExpiration)
        external
        onlyOwner
    {
        if (newExpiration <= block.timestamp) {
            revert InvalidSessionExpiration();
        }
        if (
            permissionActive &&
            block.timestamp >= permissionExpiresAt
        ) {
            revert ExpiredSessionRequiresReauthorization();
        }

        permissionExpiresAt = newExpiration;
        _emitSessionExpirationConfigured();
    }

    function spendingUsed(address token) external view returns (uint256) {
        return _spendingBySession[sessionId][token];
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
        if (!permissionActive) revert PermissionInactive();
        if (block.timestamp >= permissionExpiresAt) {
            revert PermissionExpired(permissionExpiresAt);
        }
        if (token == address(0) || recipient == address(0) || amount == 0) {
            revert InvalidAmount();
        }
        if (!tokenAllowed[token]) revert TokenNotAllowed(token);

        uint256 limit = maxSpendingLimit[token];
        if (limit == 0) revert TokenSpendingLimitNotConfigured(token);

        uint256 spent = _spendingBySession[sessionId][token];
        if (spent > limit || amount > limit - spent) {
            revert SpendingLimitExceeded(limit, spent, amount);
        }

        uint256 newSpent = spent + amount;
        _spendingBySession[sessionId][token] = newSpent;
        IERC20(token).safeTransfer(recipient, amount);

        emit AgentTransferExecuted(
            msg.sender,
            token,
            recipient,
            amount,
            newSpent,
            sessionId
        );
    }

    function withdrawToken(
        address token,
        address recipient,
        uint256 amount
    ) external onlyOwner nonReentrant {
        if (token == address(0) || recipient == address(0) || amount == 0) {
            revert InvalidAmount();
        }

        IERC20(token).safeTransfer(recipient, amount);
        emit OwnerWithdrawal(token, recipient, amount);
    }

    function _revokeAgent(bool emergency) private {
        address agent = authorizedAgent;
        if (agent == address(0)) revert NoAuthorizedAgent();

        permissionActive = false;
        emit AgentRevoked(agent, emergency, sessionId);
    }

    function _emitSessionExpirationConfigured() private {
        emit SessionExpirationConfigured(permissionExpiresAt, sessionId);
    }
}
