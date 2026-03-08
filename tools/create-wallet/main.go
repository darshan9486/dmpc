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
	natsURL := "nats://127.0.0.1:4222"
	keyPath := "/home/deploy/dmpc/cluster/event_initiator.key"

	// Connect to NATS
	nc, err := nats.Connect(natsURL)
	if err != nil {
		fmt.Fprintf(os.Stderr, "Failed to connect to NATS: %v\n", err)
		os.Exit(1)
	}
	defer nc.Close()
	fmt.Println("Connected to NATS")

	// Load the event initiator signer
	signer, err := client.NewLocalSigner(types.EventInitiatorKeyTypeEd25519, client.LocalSignerOptions{
		KeyPath: keyPath,
	})
	if err != nil {
		fmt.Fprintf(os.Stderr, "Failed to create signer: %v\n", err)
		os.Exit(1)
	}
	fmt.Println("Loaded event initiator key")

	// Create MPC client
	mpcClient := client.NewMPCClient(client.Options{
		NatsConn: nc,
		Signer:   signer,
	})

	// Listen for wallet creation result
	walletID := uuid.New().String()
	done := make(chan bool, 1)

	err = mpcClient.OnWalletCreationResult(func(evt event.KeygenResultEvent) {
		fmt.Println("\n=== MPC Wallet Created ===")
		fmt.Printf("Wallet ID:       %s\n", evt.WalletID)
		fmt.Printf("Result Type:     %s\n", evt.ResultType)
		fmt.Printf("ECDSA PubKey:    %s\n", hex.EncodeToString(evt.ECDSAPubKey))
		fmt.Printf("EdDSA PubKey:    %s\n", hex.EncodeToString(evt.EDDSAPubKey))
		if evt.ErrorReason != "" {
			fmt.Printf("Error:           %s (%s)\n", evt.ErrorReason, evt.ErrorCode)
		}
		fmt.Println("==========================")
		done <- true
	})
	if err != nil {
		fmt.Fprintf(os.Stderr, "Failed to subscribe to results: %v\n", err)
		os.Exit(1)
	}

	// Trigger keygen
	fmt.Printf("Creating MPC wallet (ID: %s)...\n", walletID)
	err = mpcClient.CreateWallet(walletID)
	if err != nil {
		fmt.Fprintf(os.Stderr, "Failed to create wallet: %v\n", err)
		os.Exit(1)
	}
	fmt.Println("Keygen request sent, waiting for result...")

	// Wait for result with timeout
	select {
	case <-done:
		fmt.Println("\nSuccess! MPC wallet is ready.")
	case <-time.After(120 * time.Second):
		fmt.Fprintln(os.Stderr, "Timeout waiting for keygen result (120s)")
		os.Exit(1)
	}
}
