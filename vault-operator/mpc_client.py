"""
MPC client for submitting signing requests to mpcium nodes via NATS.

Protocol:
  1. Build SignTxMessage JSON (wallet_id, tx hash, key_type, etc.)
  2. Compute canonical "raw" bytes (JSON without signature field)
  3. Sign raw bytes with event initiator Ed25519 key
  4. Publish to NATS topic: mpc.signing_request.*
  5. Subscribe to mpc.mpc_signing_result.* for async result
  6. Result contains R, S, V components of the ECDSA signature
"""

import asyncio
import json
import logging
import uuid
from dataclasses import dataclass
from typing import Optional

import nats
from nacl.signing import SigningKey

logger = logging.getLogger(__name__)


@dataclass
class SigningResult:
    success: bool
    tx_id: str
    r: bytes = b""
    s: bytes = b""
    v: bytes = b""
    signature: bytes = b""
    error_code: str = ""
    error_reason: str = ""


class MPCClient:
    """Python NATS client for mpcium MPC signing."""

    def __init__(self, nats_url: str, event_initiator_key_path: str):
        self.nats_url = nats_url
        self.key_path = event_initiator_key_path
        self._nc: Optional[nats.NATS] = None
        self._js = None
        self._signing_key: Optional[SigningKey] = None
        self._pending: dict[str, asyncio.Future] = {}

    async def connect(self):
        """Connect to NATS and set up subscriptions."""
        # Load Ed25519 signing key (raw 32-byte seed)
        with open(self.key_path, "rb") as f:
            key_bytes = f.read(32)
        self._signing_key = SigningKey(key_bytes)

        self._nc = await nats.connect(self.nats_url)
        self._js = self._nc.jetstream()

        # Subscribe to signing results
        await self._nc.subscribe(
            "mpc.mpc_signing_result.*",
            cb=self._on_sign_result,
        )
        logger.info("MPC client connected to %s", self.nats_url)

    async def close(self):
        if self._nc:
            await self._nc.close()

    def _sign_message(self, raw_bytes: bytes) -> bytes:
        """Sign raw bytes with event initiator Ed25519 key."""
        signed = self._signing_key.sign(raw_bytes)
        return signed.signature  # 64-byte Ed25519 signature

    async def _on_sign_result(self, msg):
        """Handle signing result from MPC nodes."""
        try:
            data = json.loads(msg.data)
            tx_id = data.get("tx_id", "")

            if tx_id in self._pending:
                result = SigningResult(
                    success=data.get("result_type") == "success",
                    tx_id=tx_id,
                    r=bytes.fromhex(data["r"]) if data.get("r") else b"",
                    s=bytes.fromhex(data["s"]) if data.get("s") else b"",
                    v=bytes.fromhex(data["signature_recovery"]) if data.get("signature_recovery") else b"",
                    signature=bytes.fromhex(data["signature"]) if data.get("signature") else b"",
                    error_code=data.get("error_code", ""),
                    error_reason=data.get("error_reason", ""),
                )
                future = self._pending.pop(tx_id)
                if not future.done():
                    future.set_result(result)
        except Exception as e:
            logger.error("Error processing signing result: %s", e)

    async def sign_transaction(
        self,
        wallet_id: str,
        tx_hash: bytes,
        timeout: float = 120.0,
    ) -> SigningResult:
        """
        Request MPC threshold signature for a transaction hash.

        Args:
            wallet_id: MPC wallet UUID
            tx_hash: 32-byte hash to sign (EIP-1559 sighash)
            timeout: Seconds to wait for signature

        Returns:
            SigningResult with R, S, V components
        """
        tx_id = str(uuid.uuid4())

        # Build the message (matches Go's SignTxMessage struct)
        msg = {
            "key_type": "secp256k1",
            "wallet_id": wallet_id,
            "network_internal_code": "ethereum",
            "tx_id": tx_id,
            "tx": tx_hash.hex(),
        }

        # Compute canonical raw (same fields, no signature)
        raw = json.dumps({
            "key_type": msg["key_type"],
            "wallet_id": msg["wallet_id"],
            "network_internal_code": msg["network_internal_code"],
            "tx_id": msg["tx_id"],
            "tx": msg["tx"],
        }, separators=(",", ":"), sort_keys=False).encode()

        # Sign with event initiator key
        signature = self._sign_message(raw)
        msg["signature"] = signature.hex()

        # Set up future for result
        loop = asyncio.get_event_loop()
        future = loop.create_future()
        self._pending[tx_id] = future

        # Publish to NATS JetStream
        try:
            await self._js.publish(
                f"mpc.signing_request.{tx_id}",
                json.dumps(msg).encode(),
            )
            logger.info("Signing request published: tx_id=%s", tx_id)
        except Exception as e:
            self._pending.pop(tx_id, None)
            raise RuntimeError(f"Failed to publish signing request: {e}")

        # Wait for result
        try:
            result = await asyncio.wait_for(future, timeout=timeout)
            return result
        except asyncio.TimeoutError:
            self._pending.pop(tx_id, None)
            return SigningResult(
                success=False,
                tx_id=tx_id,
                error_code="TIMEOUT",
                error_reason=f"No response after {timeout}s",
            )


def build_signature_bytes(result: SigningResult) -> bytes:
    """
    Reconstruct 65-byte Ethereum signature from MPC result.
    Returns R(32) || S(32) || V(1)
    """
    r = result.r.rjust(32, b"\x00")[:32]
    s = result.s.rjust(32, b"\x00")[:32]
    v = result.v[0:1] if result.v else b"\x00"
    return r + s + v
