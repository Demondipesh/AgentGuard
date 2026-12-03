/* eslint-disable @typescript-eslint/no-require-imports */
const { randomUUID } = require("node:crypto");
const { mkdir, writeFile } = require("node:fs/promises");
const path = require("node:path");

const OUTCOMES = new Set(["SUCCESS", "FAILED", "UNKNOWN"]);

function normalizeChainId(chainId) {
  if (typeof chainId === "bigint") return chainId.toString();
  if (
    (typeof chainId === "string" || typeof chainId === "number") &&
    /^\d+$/.test(String(chainId))
  ) {
    return String(chainId);
  }
  return undefined;
}

function buildDeploymentRecord({
  timestamp = new Date().toISOString(),
  network,
  chainId,
  stage,
  transactionHash,
  receiptStatus,
  contractAddress,
  outcome,
}) {
  const parsedTimestamp = new Date(timestamp);
  if (
    typeof timestamp !== "string" ||
    Number.isNaN(parsedTimestamp.getTime())
  ) {
    throw new TypeError("Deployment record timestamp is invalid.");
  }
  timestamp = parsedTimestamp.toISOString();

  if (typeof network !== "string" || !/^[A-Za-z0-9_-]{1,48}$/.test(network)) {
    throw new TypeError("Deployment record network name is invalid.");
  }
  if (typeof stage !== "string" || !/^[A-Za-z0-9_-]{1,48}$/.test(stage)) {
    throw new TypeError("Deployment record stage is invalid.");
  }
  if (!OUTCOMES.has(outcome)) {
    throw new TypeError("Deployment record outcome is invalid.");
  }

  const record = {
    timestamp,
    network,
    chainId: normalizeChainId(chainId) ?? null,
    stage,
  };

  if (
    typeof transactionHash === "string" &&
    /^0x[0-9a-f]{64}$/i.test(transactionHash)
  ) {
    record.transactionHash = transactionHash;
  }
  if (receiptStatus === 0 || receiptStatus === 1) {
    record.receiptStatus = receiptStatus;
  }
  if (
    typeof contractAddress === "string" &&
    /^0x[0-9a-f]{40}$/i.test(contractAddress)
  ) {
    record.contractAddress = contractAddress;
  }
  record.outcome = outcome;

  return record;
}

async function persistDeploymentRecord(record, recordsDirectory) {
  if (typeof recordsDirectory !== "string" || recordsDirectory.length === 0) {
    throw new TypeError("Deployment records directory is required.");
  }
  const safeRecord = buildDeploymentRecord(record);
  const directory = path.resolve(recordsDirectory);
  await mkdir(directory, { recursive: true });

  const timestamp = safeRecord.timestamp.replace(/[:.]/g, "-");
  const filePath = path.join(directory, `${timestamp}-${randomUUID()}.json`);
  await writeFile(filePath, `${JSON.stringify(safeRecord, null, 2)}\n`, {
    encoding: "utf8",
    flag: "wx",
    mode: 0o600,
  });
  return filePath;
}

module.exports = { buildDeploymentRecord, persistDeploymentRecord };
