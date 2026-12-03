/* eslint-disable @typescript-eslint/no-require-imports */
const { expect } = require("chai");
const { ethers, network } = require("hardhat");

describe("AgentGuardExecutionVault local integration", function () {
  it("rejects agent self-authorization and non-owner configuration", async function () {
    const [owner, outsider, recipient] = await ethers.getSigners();
    const token = await ethers.deployContract("MockERC20");
    const vault = await ethers.deployContract("AgentGuardExecutionVault", [
      owner.address,
    ]);
    const latestBlock = await ethers.provider.getBlock("latest");
    const expiration = BigInt(latestBlock.timestamp + 3_600);

    await expect(
      vault.connect(outsider).authorizeAgent(outsider.address),
    ).to.be.revertedWithCustomError(vault, "UnauthorizedOwner");
    await expect(
      vault
        .connect(outsider)
        .configureTokenSpendingLimit(token.target, 100n),
    ).to.be.revertedWithCustomError(vault, "UnauthorizedOwner");
    await expect(
      vault.connect(outsider).configureSessionExpiration(expiration),
    ).to.be.revertedWithCustomError(vault, "UnauthorizedOwner");
    await expect(
      vault.connect(outsider).setTokenAllowed(token.target, true),
    ).to.be.revertedWithCustomError(vault, "UnauthorizedOwner");
    await expect(
      vault.connect(outsider).transferToken(token.target, recipient.address, 1n, 1n),
    ).to.be.revertedWithCustomError(vault, "UnauthorizedAgent");
  });

  it("completes funding, authorization, transfers, revocation, and a fresh session", async function () {
    expect(network.name).to.equal("hardhat");

    const [owner, agent, , recipient] = await ethers.getSigners();
    const token = await ethers.deployContract("MockERC20");
    const vault = await ethers.deployContract("AgentGuardExecutionVault", [
      owner.address,
    ]);

    expect(await vault.owner()).to.equal(owner.address);

    const initialVaultBalance = 1_000n;
    await token.mint(vault.target, initialVaultBalance);
    expect(await token.balanceOf(vault.target)).to.equal(initialVaultBalance);

    const spendingLimit = 100n;
    const latestBlock = await ethers.provider.getBlock("latest");
    const expiration = BigInt(latestBlock.timestamp + 3_600);

    await vault.setTokenAllowed(token.target, true);
    await vault.configureTokenSpendingLimit(token.target, spendingLimit);
    await vault.configureSessionExpiration(expiration);
    await vault.authorizeAgent(agent.address);

    expect(await vault.authorizedAgent()).to.equal(agent.address);
    expect(await vault.permissionActive()).to.equal(true);
    expect(await vault.permissionExpiresAt()).to.equal(expiration);
    expect(await vault.tokenAllowed(token.target)).to.equal(true);
    expect(await vault.maxSpendingLimit(token.target)).to.equal(spendingLimit);
    expect(await vault.sessionId()).to.equal(1n);

    await vault
      .connect(agent)
      .transferToken(token.target, recipient.address, 60n, 1n);
    expect(await token.balanceOf(recipient.address)).to.equal(60n);
    expect(await vault.spendingUsed(token.target)).to.equal(60n);

    await vault
      .connect(agent)
      .transferToken(token.target, recipient.address, 30n, 1n);
    expect(await token.balanceOf(recipient.address)).to.equal(90n);
    expect(await vault.spendingUsed(token.target)).to.equal(90n);

    await expect(
      vault.connect(agent).transferToken(token.target, recipient.address, 11n, 1n),
    )
      .to.be.revertedWithCustomError(vault, "SpendingLimitExceeded")
      .withArgs(spendingLimit, 90n, 11n);
    expect(await vault.spendingUsed(token.target)).to.equal(90n);
    expect(await token.balanceOf(recipient.address)).to.equal(90n);

    await vault.connect(owner).revokeAgent();
    expect(await vault.permissionActive()).to.equal(false);
    await expect(
      vault.connect(agent).transferToken(token.target, recipient.address, 1n, 1n),
    ).to.be.revertedWithCustomError(vault, "PermissionInactive");

    await vault.connect(owner).authorizeAgent(agent.address);
    expect(await vault.authorizedAgent()).to.equal(agent.address);
    expect(await vault.permissionActive()).to.equal(true);
    expect(await vault.permissionExpiresAt()).to.equal(expiration);
    expect(await vault.maxSpendingLimit(token.target)).to.equal(spendingLimit);
    expect(await vault.tokenAllowed(token.target)).to.equal(true);
    expect(await vault.sessionId()).to.equal(2n);
    expect(await vault.spendingUsed(token.target)).to.equal(0n);

    await vault
      .connect(agent)
      .transferToken(token.target, recipient.address, spendingLimit, 2n);
    expect(await vault.spendingUsed(token.target)).to.equal(spendingLimit);
    expect(await token.balanceOf(recipient.address)).to.equal(190n);
  });
});
