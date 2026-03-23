'use client'

import { useState, useEffect, useCallback } from 'react'
import Link from 'next/link'

const CURATOR_PASSWORD = 'Curator123!'

// ─── Auth Gate ────────────────────────────────────────────────────────────

function AuthGate({ children }: { children: React.ReactNode }) {
  const [authed, setAuthed] = useState(false)
  const [pw, setPw] = useState('')
  const [error, setError] = useState(false)

  useEffect(() => {
    if (typeof window !== 'undefined') {
      const stored = sessionStorage.getItem('curator_auth')
      if (stored === btoa(CURATOR_PASSWORD)) setAuthed(true)
    }
  }, [])

  const submit = (e: React.FormEvent) => {
    e.preventDefault()
    if (pw === CURATOR_PASSWORD) {
      sessionStorage.setItem('curator_auth', btoa(CURATOR_PASSWORD))
      setAuthed(true)
    } else {
      setError(true)
    }
  }

  if (authed) return <>{children}</>

  return (
    <div className="min-h-screen bg-zinc-950 flex items-center justify-center">
      <div className="bg-zinc-900 border border-zinc-800 rounded-xl p-10 w-[380px] shadow-2xl">
        <div className="flex items-center gap-2 mb-2">
          <div className="w-2 h-2 rounded-full bg-blue-500" />
          <span className="text-lg font-semibold tracking-tight">Curator Dashboard</span>
        </div>
        <p className="text-zinc-500 text-sm mb-6">Enter access code to continue</p>
        {error && <p className="text-red-400 text-xs mb-3">Invalid password</p>}
        <form onSubmit={submit}>
          <input
            type="password"
            value={pw}
            onChange={e => { setPw(e.target.value); setError(false) }}
            placeholder="Password"
            autoFocus
            className="w-full px-3 py-2 mb-4 rounded-md bg-zinc-800 border border-zinc-700 text-white placeholder-zinc-500 focus:outline-none focus:border-zinc-600 text-sm"
          />
          <button type="submit" className="w-full py-2 rounded-md bg-blue-600 hover:bg-blue-500 text-white text-sm font-medium transition-colors">
            Access
          </button>
        </form>
      </div>
    </div>
  )
}

// ─── Types ────────────────────────────────────────────────────────────────

interface Position {
  name: string; token: string; value_usdc: number; pct_of_nav: number; type: string
}

interface VaultStatus {
  vault_address: string; mpc_wallet: string; vault_state: string
  nav: number; share_price: number; total_supply: number
  pending_deposits: number; pending_redeems: number
  nav_age_hours: number; nav_stale: boolean; last_valuation_update: number
  positions: Position[]
}

interface PolicyData {
  on_chain: {
    owner: string; guardian: string; vault_address: string
    max_tx_value_eth: number; daily_spend_limit_eth: number
    daily_spent_eth: number; timelock_hours: number
  }
  risk: Record<string, number | boolean>
}

interface RiskData {
  breaches: string[]; all_clear: boolean
  concentrations: { name: string; value_usdc: number; concentration_pct: number; limit_pct: number; status: string }[]
  metrics: { metric: string; current: number; limit: number; unit: string; status: string }[]
}

interface DeployConfigData {
  vault: {
    name: string; symbol: string; underlying: string; mpc_wallet: string
    management_rate_bps: number; performance_rate_bps: number; enable_whitelist: boolean
  }
  policy: {
    guardian: string; governance: string; max_tx_value_eth: number
    daily_limit_eth: number; timelock_hours: number
    protocols: { name: string; address: string; functions: string[] }[]
    tokens: string[]
  }
  risk: Record<string, number | boolean>
}

// ─── API Helpers ──────────────────────────────────────────────────────────

const api = async (path: string, opts?: RequestInit) => {
  const res = await fetch(`/api/vault${path}`, {
    ...opts,
    headers: { 'Content-Type': 'application/json', ...opts?.headers },
  })
  if (!res.ok) {
    const err = await res.json().catch(() => ({ detail: res.statusText }))
    throw new Error(err.detail || res.statusText)
  }
  return res.json()
}

const apiGet = (path: string) => api(path)
const apiPost = (path: string, body?: unknown) =>
  api(path, { method: 'POST', body: body ? JSON.stringify(body) : undefined })

// ─── Shared Components ────────────────────────────────────────────────────

function Addr({ value }: { value: string }) {
  if (!value) return <span className="text-zinc-600">-</span>
  return <span className="font-mono text-xs">{value.slice(0, 6)}...{value.slice(-4)}</span>
}

const inputCls = "w-full mt-1 px-3 py-2 rounded-md bg-zinc-800 border border-zinc-700 text-white text-sm font-mono focus:outline-none focus:border-zinc-600"
const labelCls = "text-xs text-zinc-500 uppercase tracking-wide"

function RiskForm({ risk, onSave, saving }: {
  risk: Record<string, number | boolean>; onSave: (r: Record<string, number | boolean>) => void; saving: boolean
}) {
  const [form, setForm] = useState(risk)
  useEffect(() => { setForm(risk) }, [risk])
  const set = (k: string, v: number | boolean) => setForm(prev => ({ ...prev, [k]: v }))

  return (
    <div className="space-y-3">
      <div className="grid grid-cols-2 gap-3">
        {[
          ['max_single_protocol_pct', 'Max Concentration %', true],
          ['max_single_position_usdc', 'Max Position (USDC)', false],
          ['max_drawdown_pct', 'Max Drawdown %', true],
          ['max_options_delta', 'Max Options Delta', false],
          ['max_options_notional_pct', 'Max Options Notional %', true],
          ['min_usdc_reserve_pct', 'Min USDC Reserve %', true],
        ].map(([key, label, isPct]) => (
          <label key={key as string} className="block">
            <span className={labelCls}>{label as string}</span>
            <input type="number" step="0.01"
              value={isPct ? ((form[key as string] as number) * 100 || '') : (form[key as string] as number || '')}
              onChange={e => set(key as string, isPct ? parseFloat(e.target.value) / 100 : parseFloat(e.target.value))}
              className={inputCls} />
          </label>
        ))}
      </div>
      <label className="flex items-center gap-2 text-sm text-zinc-400">
        <input type="checkbox" checked={form.block_on_breach as boolean || false}
          onChange={e => set('block_on_breach', e.target.checked)} className="rounded" />
        Block transactions on breach
      </label>
      <button onClick={() => onSave(form)} disabled={saving}
        className="px-4 py-2 rounded-md bg-blue-600 hover:bg-blue-500 text-white text-sm font-medium disabled:opacity-50 transition-colors">
        {saving ? 'Saving...' : 'Save Risk Policy'}
      </button>
    </div>
  )
}

// ─── Deploy Tab ───────────────────────────────────────────────────────────

function DeployTab() {
  const [config, setConfig] = useState<DeployConfigData | null>(null)
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [msg, setMsg] = useState('')
  const [vault, setVault] = useState({ name: '', symbol: '', management_rate_bps: 100, performance_rate_bps: 1000, enable_whitelist: false })
  const [policy, setPolicy] = useState({ guardian: '', max_tx_value_eth: 1000, daily_limit_eth: 10000, timelock_hours: 48 })
  const [protocols, setProtocols] = useState<{ name: string; address: string; functions: string[] }[]>([])
  const [tokens, setTokens] = useState<string[]>([])
  const [risk, setRisk] = useState<Record<string, number | boolean>>({})

  useEffect(() => {
    apiGet('/deploy/config').then(data => {
      setConfig(data)
      setVault({ name: data.vault.name, symbol: data.vault.symbol, management_rate_bps: data.vault.management_rate_bps, performance_rate_bps: data.vault.performance_rate_bps, enable_whitelist: data.vault.enable_whitelist })
      setPolicy({ guardian: data.policy.guardian, max_tx_value_eth: data.policy.max_tx_value_eth, daily_limit_eth: data.policy.daily_limit_eth, timelock_hours: data.policy.timelock_hours })
      setProtocols(data.policy.protocols)
      setTokens(data.policy.tokens)
      setRisk(data.risk)
    }).catch(() => {}).finally(() => setLoading(false))
  }, [])

  const save = async () => {
    setSaving(true); setMsg('')
    try {
      await apiPost('/deploy/config', { vault, policy, risk })
      setMsg('Configuration saved')
    } catch (e: unknown) { setMsg(`Error: ${e instanceof Error ? e.message : 'Unknown'}`) }
    finally { setSaving(false) }
  }

  if (loading) return <div className="text-zinc-500 text-center py-12">Loading deploy configuration...</div>

  return (
    <div className="space-y-6">
      <Card title="Vault Parameters">
        <div className="grid grid-cols-2 gap-3">
          <label className="block"><span className={labelCls}>Vault Name</span>
            <input type="text" value={vault.name} onChange={e => setVault(v => ({ ...v, name: e.target.value }))} className={inputCls} /></label>
          <label className="block"><span className={labelCls}>Symbol</span>
            <input type="text" value={vault.symbol} onChange={e => setVault(v => ({ ...v, symbol: e.target.value }))} className={inputCls} /></label>
          <label className="block"><span className={labelCls}>MPC Wallet</span>
            <input type="text" value={config?.vault.mpc_wallet || ''} readOnly className={`${inputCls} opacity-50 cursor-not-allowed`} /></label>
          <label className="block"><span className={labelCls}>Underlying</span>
            <input type="text" value={config?.vault.underlying || ''} readOnly className={`${inputCls} opacity-50 cursor-not-allowed`} /></label>
          <label className="block"><span className={labelCls}>Management Fee (bps)</span>
            <input type="number" value={vault.management_rate_bps} onChange={e => setVault(v => ({ ...v, management_rate_bps: parseInt(e.target.value) || 0 }))} className={inputCls} /></label>
          <label className="block"><span className={labelCls}>Performance Fee (bps)</span>
            <input type="number" value={vault.performance_rate_bps} onChange={e => setVault(v => ({ ...v, performance_rate_bps: parseInt(e.target.value) || 0 }))} className={inputCls} /></label>
        </div>
        <label className="flex items-center gap-2 text-sm text-zinc-400 mt-3">
          <input type="checkbox" checked={vault.enable_whitelist} onChange={e => setVault(v => ({ ...v, enable_whitelist: e.target.checked }))} className="rounded" />
          Enable Depositor Whitelist
        </label>
      </Card>

      <Card title="On-Chain Policy">
        <div className="grid grid-cols-2 gap-3">
          <label className="block"><span className={labelCls}>Guardian Address</span>
            <input type="text" value={policy.guardian} onChange={e => setPolicy(p => ({ ...p, guardian: e.target.value }))} className={inputCls} /></label>
          <label className="block"><span className={labelCls}>Timelock (hours)</span>
            <input type="number" value={policy.timelock_hours} onChange={e => setPolicy(p => ({ ...p, timelock_hours: parseFloat(e.target.value) || 0 }))} className={inputCls} /></label>
          <label className="block"><span className={labelCls}>Max Tx Value (ETH)</span>
            <input type="number" value={policy.max_tx_value_eth} onChange={e => setPolicy(p => ({ ...p, max_tx_value_eth: parseFloat(e.target.value) || 0 }))} className={inputCls} /></label>
          <label className="block"><span className={labelCls}>Daily Limit (ETH)</span>
            <input type="number" value={policy.daily_limit_eth} onChange={e => setPolicy(p => ({ ...p, daily_limit_eth: parseFloat(e.target.value) || 0 }))} className={inputCls} /></label>
        </div>
      </Card>

      <Card title="Protocol Whitelist">
        <table className="w-full text-sm">
          <thead><tr className="text-zinc-500 text-xs uppercase">
            <th className="text-left py-2 pr-3">Protocol</th><th className="text-left py-2 pr-3">Address</th>
            <th className="text-left py-2 pr-3">Functions</th><th className="w-8"></th>
          </tr></thead>
          <tbody>
            {protocols.map((p, i) => (
              <tr key={i} className="border-t border-zinc-800">
                <td className="py-2 pr-3"><input type="text" value={p.name} onChange={e => { const n = [...protocols]; n[i] = { ...n[i], name: e.target.value }; setProtocols(n) }} className="w-full px-2 py-1 bg-zinc-800 border border-zinc-700 rounded text-sm text-white" /></td>
                <td className="py-2 pr-3"><input type="text" value={p.address} onChange={e => { const n = [...protocols]; n[i] = { ...n[i], address: e.target.value }; setProtocols(n) }} className="w-full px-2 py-1 bg-zinc-800 border border-zinc-700 rounded text-xs font-mono text-white" /></td>
                <td className="py-2 pr-3"><input type="text" value={p.functions.join(', ')} onChange={e => { const n = [...protocols]; n[i] = { ...n[i], functions: e.target.value.split(',').map(s => s.trim()) }; setProtocols(n) }} className="w-full px-2 py-1 bg-zinc-800 border border-zinc-700 rounded text-xs font-mono text-white" /></td>
                <td className="py-2"><button onClick={() => setProtocols(protocols.filter((_, j) => j !== i))} className="text-zinc-500 hover:text-red-400 text-xs">x</button></td>
              </tr>
            ))}
          </tbody>
        </table>
        <button onClick={() => setProtocols([...protocols, { name: '', address: '', functions: [] }])} className="px-3 py-1 mt-2 rounded bg-zinc-800 text-zinc-400 hover:text-white text-xs transition-colors">+ Add Protocol</button>
      </Card>

      <Card title="Token Whitelist">
        <div className="space-y-2">
          {tokens.map((t, i) => (
            <div key={i} className="flex items-center gap-2">
              <input type="text" value={t} onChange={e => { const n = [...tokens]; n[i] = e.target.value; setTokens(n) }} className={`flex-1 ${inputCls}`} />
              <button onClick={() => setTokens(tokens.filter((_, j) => j !== i))} className="text-zinc-500 hover:text-red-400 text-xs">x</button>
            </div>
          ))}
          <button onClick={() => setTokens([...tokens, ''])} className="px-3 py-1 rounded bg-zinc-800 text-zinc-400 hover:text-white text-xs transition-colors">+ Add Token</button>
        </div>
      </Card>

      <Card title="Off-Chain Risk Limits">
        <RiskForm risk={risk} onSave={setRisk} saving={false} />
      </Card>

      <Card title="Save & Deploy">
        <div className="flex items-center gap-3 mb-4">
          <button onClick={save} disabled={saving} className="px-4 py-2 rounded-md bg-blue-600 hover:bg-blue-500 text-white text-sm font-medium disabled:opacity-50 transition-colors">
            {saving ? 'Saving...' : 'Save Configuration'}
          </button>
          {msg && <span className={`text-sm ${msg.startsWith('Error') ? 'text-red-400' : 'text-emerald-400'}`}>{msg}</span>}
        </div>
        <div className="bg-zinc-800 border border-zinc-700 rounded-md p-3 text-xs font-mono text-zinc-400">
          <p className="text-zinc-500 mb-2"># Deploy command (run manually):</p>
          <p className="text-zinc-300 select-all">cd /home/deploy/dmpc/contracts && source .env.mainnet</p>
          <p className="text-zinc-300 select-all">forge script script/DeployMainnet.s.sol:DeployAll --rpc-url $RPC_URL --broadcast --verify</p>
        </div>
      </Card>
    </div>
  )
}

// ─── Manage Tab ───────────────────────────────────────────────────────────

function ManageTab() {
  const [status, setStatus] = useState<VaultStatus | null>(null)
  const [policyData, setPolicyData] = useState<PolicyData | null>(null)
  const [riskData, setRiskData] = useState<RiskData | null>(null)
  const [loading, setLoading] = useState(true)
  const [actionLoading, setActionLoading] = useState('')
  const [actionMsg, setActionMsg] = useState('')
  const [riskSaving, setRiskSaving] = useState(false)
  const [changeType, setChangeType] = useState('protocol')
  const [changeProtocol, setChangeProtocol] = useState('')
  const [changeFuncSelector, setChangeFuncSelector] = useState('')
  const [changeMaxTx, setChangeMaxTx] = useState('')
  const [changeDailyLimit, setChangeDailyLimit] = useState('')
  const [changeSubmitting, setChangeSubmitting] = useState(false)

  const fetchAll = useCallback(async () => {
    try {
      const [s, p, r] = await Promise.all([apiGet('/status'), apiGet('/policy'), apiGet('/risk')])
      setStatus(s); setPolicyData(p); setRiskData(r)
    } catch (e) { console.error('Fetch error:', e) }
    finally { setLoading(false) }
  }, [])

  useEffect(() => { fetchAll(); const i = setInterval(fetchAll, 30000); return () => clearInterval(i) }, [fetchAll])

  const doAction = async (action: string) => {
    setActionLoading(action); setActionMsg('')
    try { const res = await apiPost(`/${action}`); setActionMsg(res.message || `${action} done`); fetchAll() }
    catch (e: unknown) { setActionMsg(`Error: ${e instanceof Error ? e.message : 'Unknown'}`) }
    finally { setActionLoading('') }
  }

  const saveRisk = async (form: Record<string, number | boolean>) => {
    setRiskSaving(true)
    try { await apiPost('/risk-policy', form); fetchAll() } catch (e) { console.error(e) }
    finally { setRiskSaving(false) }
  }

  const submitChange = async () => {
    setChangeSubmitting(true)
    try {
      const body: Record<string, unknown> = { change_type: changeType }
      if (changeType === 'protocol') { body.protocol = changeProtocol; body.approved = true }
      else if (changeType === 'function') { body.protocol = changeProtocol; body.func_selector = changeFuncSelector; body.approved = true }
      else if (changeType === 'limits') { body.max_tx_value = parseInt(changeMaxTx) || 0; body.daily_limit = parseInt(changeDailyLimit) || 0 }
      await apiPost('/policy/submit-change', body)
      setActionMsg('Policy change submitted to timelock')
    } catch (e: unknown) { setActionMsg(`Error: ${e instanceof Error ? e.message : 'Unknown'}`) }
    finally { setChangeSubmitting(false) }
  }

  if (loading) return <div className="text-zinc-500 text-center py-12">Loading vault data...</div>
  if (!status) return <div className="text-red-400 text-center py-12">Failed to connect to vault operator API</div>

  return (
    <div className="space-y-6">
      {/* Overview Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        {[
          { label: 'NAV', value: `$${status.nav.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`, sub: 'USDC' },
          { label: 'Share Price', value: status.share_price.toFixed(6) },
          { label: 'Pending Deposits', value: `$${status.pending_deposits.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}` },
          { label: 'NAV Age', value: status.nav_age_hours < 1000 ? `${status.nav_age_hours.toFixed(1)}h` : '---', warn: status.nav_stale },
        ].map((c, i) => (
          <div key={i} className="rounded-lg border border-zinc-800 bg-zinc-900 p-3">
            <div className="text-xs text-zinc-500 uppercase tracking-wide mb-1">{c.label}</div>
            <div className={`text-xl font-mono font-semibold ${c.warn ? 'text-red-400' : 'text-white'}`}>{c.value}</div>
            {c.sub && <div className="text-xs text-zinc-600">{c.sub}</div>}
            {c.warn && <span className="text-[10px] font-medium px-1.5 py-0.5 rounded bg-red-900 text-red-400">STALE</span>}
          </div>
        ))}
      </div>

      {/* Positions */}
      <Card title="Positions">
        <table className="w-full text-sm">
          <thead><tr className="text-zinc-500 text-xs uppercase"><th className="text-left py-2">Asset</th><th className="text-right py-2">Value (USDC)</th><th className="text-right py-2">% of NAV</th></tr></thead>
          <tbody>
            {status.positions.filter(p => p.value_usdc > 0).map((pos, i) => (
              <tr key={i} className="border-t border-zinc-800">
                <td className="py-2 text-white">{pos.name}</td>
                <td className="py-2 text-right font-mono">${pos.value_usdc.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</td>
                <td className="py-2 text-right font-mono text-zinc-500">{pos.pct_of_nav.toFixed(1)}%</td>
              </tr>
            ))}
          </tbody>
        </table>
      </Card>

      {/* Risk */}
      <Card title="Risk Status">
        {riskData && (<>
          <div className={`inline-flex items-center px-3 py-1 rounded-full text-sm font-medium mb-3 ${riskData.all_clear ? 'bg-emerald-900/50 text-emerald-400' : 'bg-red-900/50 text-red-400'}`}>
            {riskData.all_clear ? 'ALL CLEAR' : `${riskData.breaches.length} BREACH${riskData.breaches.length > 1 ? 'ES' : ''}`}
          </div>
          {!riskData.all_clear && <div className="mb-3 space-y-1">{riskData.breaches.map((b, i) => <div key={i} className="text-sm text-red-400">{b}</div>)}</div>}
          <table className="w-full text-sm">
            <thead><tr className="text-zinc-500 text-xs uppercase"><th className="text-left py-2">Metric</th><th className="text-right py-2">Current</th><th className="text-right py-2">Limit</th><th className="text-right py-2">Status</th></tr></thead>
            <tbody>{riskData.metrics.map((m, i) => (
              <tr key={i} className="border-t border-zinc-800">
                <td className="py-2 text-white">{m.metric}</td>
                <td className="py-2 text-right font-mono">{m.current.toFixed(1)}{m.unit === '%' ? '%' : ` ${m.unit}`}</td>
                <td className="py-2 text-right font-mono text-zinc-500">{m.limit}{m.unit === '%' ? '%' : ` ${m.unit}`}</td>
                <td className="py-2 text-right"><span className={`text-xs font-medium px-2 py-0.5 rounded ${m.status === 'ok' ? 'bg-emerald-900 text-emerald-400' : 'bg-red-900 text-red-400'}`}>{m.status === 'ok' ? 'OK' : 'BREACH'}</span></td>
              </tr>
            ))}</tbody>
          </table>
        </>)}
      </Card>

      {/* Risk Policy */}
      <Card title="Off-Chain Risk Policy">
        {policyData && <RiskForm risk={policyData.risk} onSave={saveRisk} saving={riskSaving} />}
      </Card>

      {/* On-Chain Policy */}
      <Card title="On-Chain Policy">
        {policyData && (<div className="space-y-4">
          <div className="grid grid-cols-2 lg:grid-cols-3 gap-3 text-sm">
            {[
              ['Owner', <Addr key="o" value={policyData.on_chain.owner} />],
              ['Guardian', <Addr key="g" value={policyData.on_chain.guardian} />],
              ['Max Tx', <span key="t" className="font-mono">{policyData.on_chain.max_tx_value_eth.toLocaleString()} ETH</span>],
              ['Daily Limit', <span key="d" className="font-mono">{policyData.on_chain.daily_spend_limit_eth.toLocaleString()} ETH</span>],
              ['Daily Spent', <span key="s" className="font-mono">{policyData.on_chain.daily_spent_eth.toFixed(2)} ETH</span>],
              ['Timelock', <span key="l" className="font-mono">{policyData.on_chain.timelock_hours}h</span>],
            ].map(([label, val], i) => <div key={i}><span className={labelCls}>{label as string}</span><div className="mt-1">{val}</div></div>)}
          </div>
          <div className="border-t border-zinc-800 pt-4">
            <h4 className="text-xs font-medium text-zinc-500 uppercase tracking-wider mb-3">Propose Change</h4>
            <div className="flex flex-wrap gap-2 mb-3">
              {['protocol', 'function', 'limits'].map(t => (
                <button key={t} onClick={() => setChangeType(t)} className={`px-3 py-1 rounded text-xs font-medium transition-colors ${changeType === t ? 'bg-blue-600 text-white' : 'bg-zinc-800 text-zinc-400 hover:text-white'}`}>
                  {t === 'protocol' ? 'Protocol' : t === 'function' ? 'Function' : 'Limits'}
                </button>
              ))}
            </div>
            <div className="grid grid-cols-2 gap-3">
              {(changeType === 'protocol' || changeType === 'function') && (
                <label className="block"><span className={labelCls}>Protocol Address</span>
                  <input type="text" value={changeProtocol} onChange={e => setChangeProtocol(e.target.value)} placeholder="0x..." className={inputCls} /></label>
              )}
              {changeType === 'function' && (
                <label className="block"><span className={labelCls}>Function Selector</span>
                  <input type="text" value={changeFuncSelector} onChange={e => setChangeFuncSelector(e.target.value)} placeholder="0xaabbccdd" className={inputCls} /></label>
              )}
              {changeType === 'limits' && (<>
                <label className="block"><span className={labelCls}>Max Tx Value (wei)</span>
                  <input type="text" value={changeMaxTx} onChange={e => setChangeMaxTx(e.target.value)} className={inputCls} /></label>
                <label className="block"><span className={labelCls}>Daily Limit (wei)</span>
                  <input type="text" value={changeDailyLimit} onChange={e => setChangeDailyLimit(e.target.value)} className={inputCls} /></label>
              </>)}
            </div>
            <button onClick={submitChange} disabled={changeSubmitting} className="mt-3 px-4 py-2 rounded-md bg-blue-600 hover:bg-blue-500 text-white text-sm font-medium disabled:opacity-50 transition-colors">
              {changeSubmitting ? 'Submitting...' : 'Submit to Timelock'}
            </button>
          </div>
        </div>)}
      </Card>

      {/* Actions */}
      <Card title="Actions">
        <div className="flex flex-wrap items-center gap-3">
          <button onClick={() => doAction('nav/update')} disabled={!!actionLoading} className="px-4 py-2 rounded-md bg-blue-600 hover:bg-blue-500 text-white text-sm font-medium disabled:opacity-50 transition-colors">
            {actionLoading === 'nav/update' ? 'Updating NAV...' : 'Update NAV'}
          </button>
          <button onClick={() => doAction('settle')} disabled={!!actionLoading} className="px-4 py-2 rounded-md bg-zinc-800 hover:bg-zinc-700 text-white text-sm font-medium disabled:opacity-50 transition-colors">
            {actionLoading === 'settle' ? 'Settling...' : 'Settle'}
          </button>
          {actionMsg && <span className={`text-sm ${actionMsg.startsWith('Error') ? 'text-red-400' : 'text-emerald-400'}`}>{actionMsg}</span>}
        </div>
        {status.last_valuation_update > 0 && (
          <div className="text-xs text-zinc-500 mt-2">Last NAV update: {new Date(status.last_valuation_update * 1000).toLocaleString()}</div>
        )}
      </Card>
    </div>
  )
}

// ─── Card ─────────────────────────────────────────────────────────────────

function Card({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="rounded-lg border border-zinc-800 bg-zinc-900 p-5">
      <h3 className="text-xs font-medium text-zinc-500 uppercase tracking-wider mb-3">{title}</h3>
      {children}
    </div>
  )
}

// ─── Main Page ────────────────────────────────────────────────────────────

export default function CuratorManagePage() {
  const [tab, setTab] = useState<'deploy' | 'manage'>('manage')

  return (
    <AuthGate>
      <div className="min-h-screen bg-zinc-950 text-white">
        <div className="max-w-5xl mx-auto px-4 py-6">
          <div className="flex items-center justify-between mb-6">
            <div>
              <Link href="/curator" className="text-xs text-zinc-500 hover:text-zinc-400 mb-1 block">&larr; Back to Curator</Link>
              <h1 className="text-xl font-semibold tracking-tight">Vault Curator Dashboard</h1>
            </div>
            <div className="flex border border-zinc-800 rounded-md overflow-hidden">
              {(['deploy', 'manage'] as const).map(t => (
                <button key={t} onClick={() => setTab(t)}
                  className={`px-4 py-1.5 text-sm font-medium transition-colors ${tab === t ? 'bg-zinc-800 text-white border-b-2 border-blue-500' : 'text-zinc-500 hover:text-zinc-300'}`}>
                  {t.charAt(0).toUpperCase() + t.slice(1)}
                </button>
              ))}
            </div>
          </div>
          {tab === 'deploy' ? <DeployTab /> : <ManageTab />}
        </div>
      </div>
    </AuthGate>
  )
}
