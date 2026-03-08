#!/bin/bash
# DMPC Dev Cluster Setup — 3 mpcium nodes, NATS, Consul (no Docker)
set -e

DMPC_DIR="/home/deploy/dmpc"
MPCIUM="$DMPC_DIR/mpcium/mpcium"
MPCIUM_CLI="$DMPC_DIR/mpcium/mpcium-cli"
CLUSTER_DIR="$DMPC_DIR/cluster"
NUM_NODES=3
THRESHOLD=2
NATS_URL="nats://127.0.0.1:4222"
CONSUL_ADDR="127.0.0.1:8500"

export PATH="/home/deploy/.local/go/bin:$HOME/go/bin:$PATH"

echo "=== DMPC Dev Cluster Setup ==="
echo "Nodes: $NUM_NODES | Threshold: $THRESHOLD"
echo ""

# 1. Create cluster directory
mkdir -p "$CLUSTER_DIR"
cd "$CLUSTER_DIR"

# 2. Generate peers
echo "[1/6] Generating peers..."
$MPCIUM_CLI generate-peers -n $NUM_NODES -o peers.json
echo "  peers.json created"

# 3. Generate event initiator (used by client to trigger keygen/signing)
echo "[2/6] Generating event initiator..."
$MPCIUM_CLI generate-initiator
echo "  event_initiator.key + event_initiator.identity.json created"

# Extract initiator public key
INITIATOR_PUBKEY=$(python3 -c "import json; print(json.load(open('event_initiator.identity.json'))['public_key'])" 2>/dev/null || jq -r '.public_key' event_initiator.identity.json 2>/dev/null)
echo "  Initiator pubkey: ${INITIATOR_PUBKEY:0:20}..."

# 4. Generate chain code and password
CHAIN_CODE=$(openssl rand -hex 32)
BADGER_PASSWORD=$(openssl rand -base64 48 | tr -d "=+/" | head -c 32)

# 5. Create per-node configs and identities
echo "[3/6] Generating node configs and identities..."
for i in $(seq 0 $(($NUM_NODES - 1))); do
    NODE_DIR="$CLUSTER_DIR/node$i"
    mkdir -p "$NODE_DIR/identity" "$NODE_DIR/db" "$NODE_DIR/backups"

    # Copy peers.json first (generate-identity needs it)
    cp "$CLUSTER_DIR/peers.json" "$NODE_DIR/peers.json"

    # Generate identity for this node
    cd "$NODE_DIR"
    $MPCIUM_CLI generate-identity --node "node$i"
    # move identity files into identity subdir
    mv -f node${i}_identity.json identity/ 2>/dev/null || true
    mv -f node${i}.key identity/ 2>/dev/null || true
    mv -f node${i}.key.age identity/ 2>/dev/null || true

    # Write node config
    cat > "$NODE_DIR/config.yaml" << EOF
nats:
  url: $NATS_URL

consul:
  address: $CONSUL_ADDR

mpc_threshold: $THRESHOLD
environment: development
badger_password: "$BADGER_PASSWORD"
event_initiator_pubkey: "$INITIATOR_PUBKEY"
chain_code: "$CHAIN_CODE"
db_path: "$NODE_DIR/db"
backup_enabled: true
backup_period_seconds: 300
backup_dir: "$NODE_DIR/backups"
max_concurrent_keygen: 2
max_concurrent_signing: 10
session_warm_up_delay_ms: 500
EOF

    echo "  node$i configured"
    cd "$CLUSTER_DIR"
done

# 6. Distribute identity files to all nodes
echo "[4/6] Distributing identity files across nodes..."
for i in $(seq 0 $(($NUM_NODES - 1))); do
    for j in $(seq 0 $(($NUM_NODES - 1))); do
        if [ $i -ne $j ]; then
            cp "$CLUSTER_DIR/node$i/identity/node${i}_identity.json" "$CLUSTER_DIR/node$j/identity/"
        fi
    done
done
echo "  All identity files distributed"

# 7. Write startup scripts
echo "[5/6] Writing startup scripts..."

# NATS server
cat > "$CLUSTER_DIR/start-nats.sh" << EOF
#!/bin/bash
echo "Starting NATS server on :4222..."
exec /home/deploy/.local/bin/nats-server -js -p 4222
EOF
chmod +x "$CLUSTER_DIR/start-nats.sh"

# Consul
cat > "$CLUSTER_DIR/start-consul.sh" << EOF
#!/bin/bash
echo "Starting Consul agent on :8500..."
mkdir -p /tmp/consul-data
exec /home/deploy/.local/bin/consul agent -dev -data-dir=/tmp/consul-data -bind=127.0.0.1 -client=127.0.0.1
EOF
chmod +x "$CLUSTER_DIR/start-consul.sh"

# Per-node start scripts
for i in $(seq 0 $(($NUM_NODES - 1))); do
    cat > "$CLUSTER_DIR/start-node$i.sh" << EOF
#!/bin/bash
echo "Starting mpcium node$i..."
cd $CLUSTER_DIR/node$i
exec $MPCIUM start -n node$i --peers peers.json
EOF
    chmod +x "$CLUSTER_DIR/start-node$i.sh"
done

# All-in-one starter
cat > "$CLUSTER_DIR/start-all.sh" << 'STARTEOF'
#!/bin/bash
# Start entire DMPC dev cluster in background
CLUSTER_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
LOG_DIR="$CLUSTER_DIR/logs"
mkdir -p "$LOG_DIR"

echo "=== Starting DMPC Dev Cluster ==="

# Start NATS
echo "Starting NATS..."
$CLUSTER_DIR/start-nats.sh > "$LOG_DIR/nats.log" 2>&1 &
echo $! > "$CLUSTER_DIR/nats.pid"
sleep 2

# Start Consul
echo "Starting Consul..."
$CLUSTER_DIR/start-consul.sh > "$LOG_DIR/consul.log" 2>&1 &
echo $! > "$CLUSTER_DIR/consul.pid"
sleep 3

# Start MPC nodes
for i in 0 1 2; do
    echo "Starting node$i..."
    $CLUSTER_DIR/start-node$i.sh > "$LOG_DIR/node$i.log" 2>&1 &
    echo $! > "$CLUSTER_DIR/node$i.pid"
    sleep 1
done

echo ""
echo "=== Cluster Running ==="
echo "NATS:    pid $(cat $CLUSTER_DIR/nats.pid)    | log: $LOG_DIR/nats.log"
echo "Consul:  pid $(cat $CLUSTER_DIR/consul.pid)  | log: $LOG_DIR/consul.log"
echo "Node 0:  pid $(cat $CLUSTER_DIR/node0.pid)   | log: $LOG_DIR/node0.log"
echo "Node 1:  pid $(cat $CLUSTER_DIR/node1.pid)   | log: $LOG_DIR/node1.log"
echo "Node 2:  pid $(cat $CLUSTER_DIR/node2.pid)   | log: $LOG_DIR/node2.log"
echo ""
echo "Stop all: $CLUSTER_DIR/stop-all.sh"
STARTEOF
chmod +x "$CLUSTER_DIR/start-all.sh"

# Stop script
cat > "$CLUSTER_DIR/stop-all.sh" << 'STOPEOF'
#!/bin/bash
CLUSTER_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
echo "Stopping DMPC dev cluster..."
for pidfile in "$CLUSTER_DIR"/*.pid; do
    if [ -f "$pidfile" ]; then
        pid=$(cat "$pidfile")
        name=$(basename "$pidfile" .pid)
        if kill -0 "$pid" 2>/dev/null; then
            kill "$pid"
            echo "  Stopped $name (pid $pid)"
        fi
        rm -f "$pidfile"
    fi
done
echo "Cluster stopped."
STOPEOF
chmod +x "$CLUSTER_DIR/stop-all.sh"

echo "[6/6] Setup complete!"
echo ""
echo "=== Cluster directory: $CLUSTER_DIR ==="
echo ""
echo "To start:  $CLUSTER_DIR/start-all.sh"
echo "To stop:   $CLUSTER_DIR/stop-all.sh"
echo ""
echo "Key files:"
echo "  cluster/event_initiator.key          — client signing key (keep secret)"
echo "  cluster/event_initiator.identity.json — client public key"
echo "  cluster/peers.json                   — node peer IDs"
echo "  cluster/node{0,1,2}/config.yaml      — per-node config"
echo "  cluster/node{0,1,2}/identity/         — node identity keys"
