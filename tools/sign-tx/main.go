package main

import (
	"encoding/hex"
	"fmt"
	"os"
	"time"

	"github.com/fystack/mpcium/pkg/client"
	"github.com/fystack/mpcium/pkg/event"
	"github.com/fystack/mpcium/pkg/types"
	"github.com/google/uuid"
	"github.com/nats-io/nats.go"
)

func main() {
	if len(os.Args) < 3 {
		fmt.Fprintf(os.Stderr, "Usage: sign-tx <wallet-id> <tx-hash-hex>\n")
		fmt.Fprintf(os.Stderr, "  wallet-id:   The MPC wallet ID (from create-wallet)\n")
		fmt.Fprintf(os.Stderr, "  tx-hash-hex: The 32-byte transaction hash to sign (hex encoded)\n")
		os.Exit(1)
	}

	walletID := os.Args[1]
	txHashHex := os.Args[2]

	txHash, err := hex.DecodeString(txHashHex)
	if err != nil {
		fmt.Fprintf(os.Stderr, "Invalid tx hash hex: %v\n", err)
		os.Exit(1)
	}

	natsURL := "nats://127.0.0.1:4222"
	keyPath := "/home/deploy/dmpc/cluster/event_initiator.key"

	// Connect to NATS
	nc, err := nats.Connect(natsURL)
	if err != nil {
		fmt.Fprintf(os.Stderr, "Failed to connect to NATS: %v\n", err)
		os.Exit(1)
	}
	defer nc.Close()

	// Load signer
	signer, err := client.NewLocalSigner(types.EventInitiatorKeyTypeEd25519, client.LocalSignerOptions{
		KeyPath: keyPath,
	})
	if err != nil {
		fmt.Fprintf(os.Stderr, "Failed to create signer: %v\n", err)
		os.Exit(1)
	}

	// Create MPC client
	mpcClient := client.NewMPCClient(client.Options{
		NatsConn: nc,
		Signer:   signer,
	})

	// Listen for signing result
	txID := uuid.New().String()
	done := make(chan bool, 1)

	err = mpcClient.OnSignResult(func(evt event.SigningResultEvent) {
		if evt.TxID != txID {
			return // not our transaction
		}
		fmt.Println("\n=== MPC Signature Result ===")
		fmt.Printf("Wallet ID:  %s\n", evt.WalletID)
		fmt.Printf("Tx ID:      %s\n", evt.TxID)
		fmt.Printf("Result:     %s\n", evt.ResultType)
		if evt.ErrorReason != "" {
			fmt.Printf("Error:      %s (%s)\n", evt.ErrorReason, evt.ErrorCode)
		} else {
			fmt.Printf("R:          %s\n", hex.EncodeToString(evt.R))
			fmt.Printf("S:          %s\n", hex.EncodeToString(evt.S))
			fmt.Printf("Recovery:   %s\n", hex.EncodeToString(evt.SignatureRecovery))
			// Compose the full 65-byte signature (R || S || V)
			sig := make([]byte, 0, 65)
			sig = append(sig, evt.R...)
			sig = append(sig, evt.S...)
			sig = append(sig, evt.SignatureRecovery...)
			fmt.Printf("Full Sig:   %s\n", hex.EncodeToString(sig))
		}
		fmt.Println("============================")
		done <- true
	})
	if err != nil {
		fmt.Fprintf(os.Stderr, "Failed to subscribe to results: %v\n", err)
		os.Exit(1)
	}

	// Send signing request
	fmt.Printf("Signing tx hash with MPC wallet...\n")
	fmt.Printf("  Wallet ID: %s\n", walletID)
	fmt.Printf("  Tx ID:     %s\n", txID)
	fmt.Printf("  Hash:      %s\n", txHashHex)

	err = mpcClient.SignTransaction(&types.SignTxMessage{
		KeyType:             types.KeyTypeSecp256k1,
		WalletID:            walletID,
		NetworkInternalCode: "ethereum",
		TxID:                txID,
		Tx:                  txHash,
	})
	if err != nil {
		fmt.Fprintf(os.Stderr, "Failed to send signing request: %v\n", err)
		os.Exit(1)
	}
	fmt.Println("Signing request sent, waiting for result...")

	// Wait for result
	select {
	case <-done:
		fmt.Println("\nSigning complete.")
	case <-time.After(120 * time.Second):
		fmt.Fprintln(os.Stderr, "Timeout waiting for signing result (120s)")
		os.Exit(1)
	}
}
