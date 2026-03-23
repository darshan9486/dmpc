"""
Vault Operator API — FastAPI endpoints for the curator dashboard.

Provides read endpoints for vault state, policy, risk status, and deploy config,
plus write endpoints for NAV updates, settlement, risk policy changes, and
on-chain policy governance.

Security: Bearer token via API_TOKEN env var. Only accessible from localhost
via ProjectHub's next.config.js rewrite proxy.
"""

import json
import logging
import os
import time
from typing import Optional

from fastapi import FastAPI, HTTPException, Depends, Header
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel

logger = logging.getLogger("api")

app = FastAPI(title="Vault Operator API", version="1.0.0")

app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://localhost:5025", "http://127.0.0.1:5025"],
    allow_methods=["*"],
    allow_headers=["*"],
)

# Global reference to the operator — set by operator.py on startup
_operator = None

API_TOKEN = os.getenv("API_TOKEN", "")

ENV_MAINNET_PATH = os.path.join(os.path.dirname(__file__), "..", "contracts", ".env.mainnet")
RISK_POLICY_PATH = os.path.join(os.path.dirname(__file__), "risk_policy.json")


def set_operator(operator):
    global _operator
    _operator = operator


def get_operator():
    if _operator is None:
        raise HTTPException(status_code=503, detail="Operator not initialized")
    return _operator


async def verify_token(authorization: Optional[str] = Header(None)):
    if API_TOKEN and API_TOKEN != "":
        if not authorization or not authorization.startswith("Bearer "):
            raise HTTPException(status_code=401, detail="Missing bearer token")
        token = authorization.removeprefix("Bearer ")
        if token != API_TOKEN:
            raise HTTPException(status_code=403, detail="Invalid token")


# ─── Pydantic Models ──────────────────────────────────────────────────────

class RiskPolicyUpdate(BaseModel):
    max_single_protocol_pct: Optional[float] = None
    max_single_position_usdc: Optional[float] = None
    max_drawdown_pct: Optional[float] = None
    max_options_delta: Optional[float] = None
    max_options_notional_pct: Optional[float] = None
    min_usdc_reserve_pct: Optional[float] = None
    alert_on_breach: Optional[bool] = None
    block_on_breach: Optional[bool] = None


class PolicyChangeRequest(BaseModel):
    change_type: str  # "protocol", "function", "limits", "timelock"
    protocol: Optional[str] = None
    approved: Optional[bool] = None
    func_selector: Optional[str] = None
    max_tx_value: Optional[int] = None
    daily_limit: Optional[int] = None


class FinalizeRequest(BaseModel):
    change_id: str


class RevokeRequest(BaseModel):
    change_id: str


class DeployConfig(BaseModel):
    vault: Optional[dict] = None
    policy: Optional[dict] = None
    risk: Optional[dict] = None


# ─── READ Endpoints ───────────────────────────────────────────────────────

@app.get("/api/status")
async def get_status(auth=Depends(verify_token)):
    op = get_operator()
    try:
        state = op.monitor.get_state()
        breakdown = op.nav_calc.calculate_nav()

        positions = []
        for pos in breakdown.positions:
            pct = pos.value_usdc / breakdown.total_nav * 100 if breakdown.total_nav > 0 else 0
            positions.append({
                "name": pos.name,
                "token": pos.token,
                "value_usdc": pos.value_usdc / 1e6,
                "pct_of_nav": round(pct, 2),
                "type": "position",
            })

        return {
            "vault_address": op.config.vault_address,
            "mpc_wallet": op.config.mpc_wallet_address,
            "vault_state": ["Open", "Closing", "Closed"][state.vault_state],
            "nav": breakdown.total_nav / 1e6,
            "share_price": round(state.share_price, 6),
            "total_supply": state.total_supply / 1e6,
            "pending_deposits": state.pending_deposits / 1e6,
            "pending_redeems": state.pending_redeems,
            "nav_age_hours": round(state.nav_age_hours, 2),
            "nav_stale": state.is_nav_stale,
            "last_valuation_update": state.last_valuation_update,
            "positions": positions,
        }
    except Exception as e:
        logger.error("Status error: %s", e, exc_info=True)
        raise HTTPException(status_code=500, detail=str(e))


@app.get("/api/policy")
async def get_policy(auth=Depends(verify_token)):
    op = get_operator()
    try:
        on_chain = op.policy.get_on_chain_policy()
        risk = op.policy.get_risk_policy()

        return {
            "on_chain": {
                "owner": on_chain.owner,
                "guardian": on_chain.guardian,
                "vault_address": on_chain.vault_address,
                "max_tx_value_eth": on_chain.max_tx_value / 1e18,
                "daily_spend_limit_eth": on_chain.daily_spend_limit / 1e18,
                "daily_spent_eth": on_chain.daily_spent / 1e18,
                "timelock_hours": on_chain.timelock_duration / 3600,
            },
            "risk": risk,
        }
    except Exception as e:
        logger.error("Policy error: %s", e, exc_info=True)
        raise HTTPException(status_code=500, detail=str(e))


@app.get("/api/risk")
async def get_risk(auth=Depends(verify_token)):
    op = get_operator()
    try:
        breakdown = op.nav_calc.calculate_nav()
        breaches = op.policy.check_risk(breakdown)
        risk = op.policy.get_risk_policy()

        concentrations = []
        for pos in breakdown.positions:
            if breakdown.total_nav > 0:
                pct = pos.value_usdc / breakdown.total_nav
                concentrations.append({
                    "name": pos.name,
                    "value_usdc": pos.value_usdc / 1e6,
                    "concentration_pct": round(pct * 100, 2),
                    "limit_pct": round(risk.get("max_single_protocol_pct", 1.0) * 100, 0),
                    "status": "breach" if pct > risk.get("max_single_protocol_pct", 1.0) else "ok",
                })

        # USDC reserve check
        usdc_value = sum(p.value_usdc for p in breakdown.positions if p.name == "USDC")
        reserve_pct = usdc_value / breakdown.total_nav if breakdown.total_nav > 0 else 0
        min_reserve = risk.get("min_usdc_reserve_pct", 0)

        metrics = [
            {
                "metric": "Max Concentration",
                "current": max((p.value_usdc / breakdown.total_nav * 100 if breakdown.total_nav > 0 else 0) for p in breakdown.positions) if breakdown.positions else 0,
                "limit": risk.get("max_single_protocol_pct", 1.0) * 100,
                "unit": "%",
                "status": "ok",
            },
            {
                "metric": "Max Position Size",
                "current": max((p.value_usdc / 1e6) for p in breakdown.positions) if breakdown.positions else 0,
                "limit": risk.get("max_single_position_usdc", 0),
                "unit": "USDC",
                "status": "ok",
            },
            {
                "metric": "USDC Reserve",
                "current": round(reserve_pct * 100, 1),
                "limit": min_reserve * 100,
                "unit": "%",
                "status": "ok" if reserve_pct >= min_reserve else "breach",
            },
        ]

        # Update status for concentration/position metrics
        for m in metrics:
            if m["metric"] == "Max Concentration" and m["current"] > m["limit"]:
                m["status"] = "breach"
            if m["metric"] == "Max Position Size" and m["current"] > m["limit"]:
                m["status"] = "breach"

        return {
            "breaches": breaches,
            "all_clear": len(breaches) == 0,
            "concentrations": concentrations,
            "metrics": metrics,
        }
    except Exception as e:
        logger.error("Risk error: %s", e, exc_info=True)
        raise HTTPException(status_code=500, detail=str(e))


@app.get("/api/policy/pending")
async def get_pending_changes(auth=Depends(verify_token)):
    # Pending changes require known change IDs — return empty for now
    # In production, track submitted change IDs in a local file
    return {"pending": []}


@app.get("/api/deploy/config")
async def get_deploy_config(auth=Depends(verify_token)):
    """Read current .env.mainnet values and risk_policy.json for pre-deploy setup."""
    env_values = _parse_env_file(ENV_MAINNET_PATH)
    risk = {}
    if os.path.exists(RISK_POLICY_PATH):
        with open(RISK_POLICY_PATH) as f:
            risk = json.load(f)

    # Parse max_tx and daily_limit from wei to ETH
    max_tx_wei = int(env_values.get("MAX_TX_VALUE", "0"))
    daily_limit_wei = int(env_values.get("DAILY_LIMIT", "0"))
    timelock_seconds = int(env_values.get("TIMELOCK_DURATION", "172800"))

    return {
        "vault": {
            "name": env_values.get("VAULT_NAME", "DV Structured Vault"),
            "symbol": env_values.get("VAULT_SYMBOL", "dvUSDC"),
            "underlying": env_values.get("USDC", "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913"),
            "mpc_wallet": env_values.get("MPC_WALLET_ADDRESS", ""),
            "management_rate_bps": int(env_values.get("MANAGEMENT_RATE", "100")),
            "performance_rate_bps": int(env_values.get("PERFORMANCE_RATE", "1000")),
            "enable_whitelist": env_values.get("ENABLE_WHITELIST", "false").lower() == "true",
        },
        "policy": {
            "guardian": env_values.get("GUARDIAN", ""),
            "governance": env_values.get("GOVERNANCE", ""),
            "max_tx_value_eth": max_tx_wei / 1e18 if max_tx_wei else 1000,
            "daily_limit_eth": daily_limit_wei / 1e18 if daily_limit_wei else 10000,
            "timelock_hours": timelock_seconds / 3600,
            "protocols": [
                {
                    "name": "Morpho Blue",
                    "address": env_values.get("MORPHO", "0xBBBBBbbBBb9cC5e90e3b3Af64bdAF62C37EEFFCb"),
                    "functions": ["supply", "withdraw", "repay", "borrow"],
                },
                {
                    "name": "Aave V3 Pool",
                    "address": env_values.get("AAVE_V3_POOL", "0xA238Dd80C259a72e81d7e4664a9801593F98d1c5"),
                    "functions": ["supply", "withdraw"],
                },
                {
                    "name": "Pendle Router",
                    "address": env_values.get("PENDLE_ROUTER", "0x888888888889758F76e7103c6CbF23ABbF58F946"),
                    "functions": ["swapExactTokenForPt", "redeemPyToToken"],
                },
            ],
            "tokens": [
                env_values.get("USDC", "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913"),
                env_values.get("WETH", "0x4200000000000000000000000000000000000006"),
            ],
        },
        "risk": risk,
    }


# ─── WRITE Endpoints ──────────────────────────────────────────────────────

@app.post("/api/nav/update")
async def trigger_nav_update(auth=Depends(verify_token)):
    op = get_operator()
    try:
        op.update_nav()
        return {"status": "ok", "message": "NAV update submitted"}
    except Exception as e:
        logger.error("NAV update error: %s", e)
        raise HTTPException(status_code=500, detail=str(e))


@app.post("/api/settle")
async def trigger_settle(auth=Depends(verify_token)):
    op = get_operator()
    try:
        op.settle()
        return {"status": "ok", "message": "Settlement submitted"}
    except Exception as e:
        logger.error("Settle error: %s", e)
        raise HTTPException(status_code=500, detail=str(e))


@app.post("/api/risk-policy")
async def update_risk_policy(update: RiskPolicyUpdate, auth=Depends(verify_token)):
    op = get_operator()
    updates = {k: v for k, v in update.model_dump().items() if v is not None}
    if not updates:
        raise HTTPException(status_code=400, detail="No fields to update")

    op.policy.update_risk_policy(updates)
    return {"status": "ok", "updated": list(updates.keys()), "policy": op.policy.get_risk_policy()}


@app.post("/api/policy/submit-change")
async def submit_policy_change(req: PolicyChangeRequest, auth=Depends(verify_token)):
    op = get_operator()
    try:
        from web3 import Web3

        if req.change_type == "protocol" and req.protocol:
            data = op.policy.propose_protocol_approval(req.protocol, req.approved or True)
        elif req.change_type == "function" and req.protocol and req.func_selector:
            selector = bytes.fromhex(req.func_selector.removeprefix("0x"))
            data = op.policy.propose_function_approval(req.protocol, selector, req.approved or True)
        elif req.change_type == "limits":
            max_tx = req.max_tx_value or 0
            daily = req.daily_limit or 0
            data = op.policy.propose_limit_change(max_tx, daily)
        else:
            raise HTTPException(status_code=400, detail=f"Invalid change type: {req.change_type}")

        change_id = Web3.keccak(data)
        tx_hash = op.policy.submit_change(change_id, data, op.config.operator_key)

        return {
            "status": "ok",
            "change_id": change_id.hex(),
            "tx_hash": tx_hash.hex(),
        }
    except HTTPException:
        raise
    except Exception as e:
        logger.error("Policy change error: %s", e)
        raise HTTPException(status_code=500, detail=str(e))


@app.post("/api/policy/finalize")
async def finalize_policy_change(req: FinalizeRequest, auth=Depends(verify_token)):
    op = get_operator()
    try:
        change_id = bytes.fromhex(req.change_id.removeprefix("0x"))
        tx_hash = op.policy.finalize_change(change_id, op.config.operator_key)
        return {"status": "ok", "tx_hash": tx_hash.hex()}
    except Exception as e:
        logger.error("Finalize error: %s", e)
        raise HTTPException(status_code=500, detail=str(e))


@app.post("/api/policy/revoke")
async def revoke_policy_change(req: RevokeRequest, auth=Depends(verify_token)):
    op = get_operator()
    try:
        change_id = bytes.fromhex(req.change_id.removeprefix("0x"))
        tx_hash = op.policy.revoke_change(change_id, op.config.operator_key)
        return {"status": "ok", "tx_hash": tx_hash.hex()}
    except Exception as e:
        logger.error("Revoke error: %s", e)
        raise HTTPException(status_code=500, detail=str(e))


@app.post("/api/deploy/config")
async def save_deploy_config(config: DeployConfig, auth=Depends(verify_token)):
    """Save deploy configuration to .env.mainnet and risk_policy.json."""
    try:
        if config.vault or config.policy:
            env_values = _parse_env_file(ENV_MAINNET_PATH)

            if config.vault:
                v = config.vault
                if "name" in v:
                    env_values["VAULT_NAME"] = v["name"]
                if "symbol" in v:
                    env_values["VAULT_SYMBOL"] = v["symbol"]
                if "management_rate_bps" in v:
                    env_values["MANAGEMENT_RATE"] = str(v["management_rate_bps"])
                if "performance_rate_bps" in v:
                    env_values["PERFORMANCE_RATE"] = str(v["performance_rate_bps"])
                if "enable_whitelist" in v:
                    env_values["ENABLE_WHITELIST"] = str(v["enable_whitelist"]).lower()

            if config.policy:
                p = config.policy
                if "guardian" in p:
                    env_values["GUARDIAN"] = p["guardian"]
                if "max_tx_value_eth" in p:
                    env_values["MAX_TX_VALUE"] = str(int(float(p["max_tx_value_eth"]) * 1e18))
                if "daily_limit_eth" in p:
                    env_values["DAILY_LIMIT"] = str(int(float(p["daily_limit_eth"]) * 1e18))
                if "timelock_hours" in p:
                    env_values["TIMELOCK_DURATION"] = str(int(float(p["timelock_hours"]) * 3600))

            _write_env_file(ENV_MAINNET_PATH, env_values)

        if config.risk:
            with open(RISK_POLICY_PATH, "w") as f:
                json.dump(config.risk, f, indent=2)

        return {"status": "ok", "message": "Configuration saved"}
    except Exception as e:
        logger.error("Save config error: %s", e)
        raise HTTPException(status_code=500, detail=str(e))


# ─── Helpers ───────────────────────────────────────────────────────────────

def _parse_env_file(path: str) -> dict:
    """Parse a .env file into a dict, preserving comments as metadata."""
    values = {}
    if not os.path.exists(path):
        return values

    with open(path) as f:
        for line in f:
            line = line.strip()
            if not line or line.startswith("#"):
                continue
            if "=" in line:
                key, _, val = line.partition("=")
                values[key.strip()] = val.strip()
    return values


def _write_env_file(path: str, values: dict):
    """Rewrite .env file preserving comments and order, updating values."""
    if not os.path.exists(path):
        # Write fresh
        lines = [f"{k}={v}\n" for k, v in values.items()]
        with open(path, "w") as f:
            f.writelines(lines)
        return

    # Read original to preserve comments and ordering
    with open(path) as f:
        original_lines = f.readlines()

    written_keys = set()
    new_lines = []

    for line in original_lines:
        stripped = line.strip()
        if stripped and not stripped.startswith("#") and "=" in stripped:
            key = stripped.split("=", 1)[0].strip()
            if key in values:
                new_lines.append(f"{key}={values[key]}\n")
                written_keys.add(key)
            else:
                new_lines.append(line)
        else:
            new_lines.append(line)

    # Append any new keys not in original
    for key, val in values.items():
        if key not in written_keys:
            new_lines.append(f"{key}={val}\n")

    with open(path, "w") as f:
        f.writelines(new_lines)
