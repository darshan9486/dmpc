package main

import (
	"context"
	"encoding/hex"
	"fmt"
	"math/big"
	"os"
	"time"

	"github.com/ethereum/go-ethereum/common"
	ethtypes "github.com/ethereum/go-ethereum/core/types"
	"github.com/ethereum/go-ethereum/crypto"
	"github.com/ethereum/go-ethereum/ethclient"
	"github.com/fystack/mpcium/pkg/client"
	"github.com/fystack/mpcium/pkg/event"
	"github.com/fystack/mpcium/pkg/types"
	"github.com/google/uuid"
	"github.com/nats-io/nats.go"
)

func main() {
	if len(os.Args) < 4 {
		fmt.Fprintf(os.Stderr, "Usage: send-tx <wallet-id> <to-address> <calldata-hex>\n")
		fmt.Fprintf(os.Stderr, "  wallet-id:     MPC wallet ID\n")
		fmt.Fprintf(os.Stderr, "  to-address:    Target contract address\n")
		fmt.Fprintf(os.Stderr, "  calldata-hex:  Hex-encoded calldata (no 0x prefix)\n")
		fmt.Fprintf(os.Stderr, "\nEnv vars:\n")
		fmt.Fprintf(os.Stderr, "  RPC_URL:    Ethereum RPC URL\n")
		fmt.Fprintf(os.Stderr, "  NATS_URL:   NATS URL (default: nats://127.0.0.1:4222)\n")
		fmt.Fprintf(os.Stderr, "  KEY_PATH:   Event initiator key path\n")
		os.Exit(1)
	}

	walletID := os.Args[1]
	toAddr := common.HexToAddress(os.Args[2])
	calldataHex := os.Args[3]

	calldata, err := hex.DecodeString(calldataHex)
	if err != nil {
		fmt.Fprintf(os.Stderr, "Invalid calldata hex: %v\n", err)
		os.Exit(1)
	}

	rpcURL := os.Getenv("RPC_URL")
	if rpcURL == "" {
		fmt.Fprintln(os.Stderr, "RPC_URL env var required")
		os.Exit(1)
	}

	natsURL := os.Getenv("NATS_URL")
	if natsURL == "" {
		natsURL = "nats://127.0.0.1:4222"
	}

	keyPath := os.Getenv("KEY_PATH")
	if keyPath == "" {
		keyPath = "/home/deploy/dmpc/cluster/event_initiator.key"
	}

	// Connect to Ethereum
	ethClient, err := ethclient.Dial(rpcURL)
	if err != nil {
		fmt.Fprintf(os.Stderr, "Failed to connect to Ethereum: %v\n", err)
		os.Exit(1)
	}
	defer ethClient.Close()

	// Get chain ID
	chainID, err := ethClient.ChainID(context.Background())
	if err != nil {
		fmt.Fprintf(os.Stderr, "Failed to get chain ID: %v\n", err)
		os.Exit(1)
	}
	fmt.Printf("Chain ID: %s\n", chainID.String())

	// Get MPC wallet's ECDSA public key to derive the address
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

	mpcClient := client.NewMPCClient(client.Options{
		NatsConn: nc,
		Signer:   signer,
	})

	// Build the unsigned EIP-1559 transaction
	// We need the MPC wallet's address to get the nonce
	// The address was derived earlier: 0x4bb727b5c7402c36f3e51640966550525d942156
	mpcAddr := common.HexToAddress("0x4bb727b5c7402c36f3e51640966550525d942156")

	nonce, err := ethClient.PendingNonceAt(context.Background(), mpcAddr)
	if err != nil {
		fmt.Fprintf(os.Stderr, "Failed to get nonce: %v\n", err)
		os.Exit(1)
	}

	gasPrice, err := ethClient.SuggestGasPrice(context.Background())
	if err != nil {
		fmt.Fprintf(os.Stderr, "Failed to get gas price: %v\n", err)
		os.Exit(1)
	}

	gasTip, err := ethClient.SuggestGasTipCap(context.Background())
	if err != nil {
		fmt.Fprintf(os.Stderr, "Failed to get gas tip: %v\n", err)
		os.Exit(1)
	}

	// Estimate gas
	gasLimit := uint64(300000) // safe default for vault operations

	tx := ethtypes.NewTx(&ethtypes.DynamicFeeTx{
		ChainID:   chainID,
		Nonce:     nonce,
		GasTipCap: gasTip,
		GasFeeCap: new(big.Int).Add(gasPrice, gasTip),
		Gas:       gasLimit,
		To:        &toAddr,
		Value:     big.NewInt(0),
		Data:      calldata,
	})

	// Get the sighash (the hash that needs to be signed)
	londonSigner := ethtypes.NewLondonSigner(chainID)
	txHash := londonSigner.Hash(tx)

	fmt.Printf("MPC Wallet:  %s\n", mpcAddr.Hex())
	fmt.Printf("To:          %s\n", toAddr.Hex())
	fmt.Printf("Nonce:       %d\n", nonce)
	fmt.Printf("Gas Limit:   %d\n", gasLimit)
	fmt.Printf("Gas Price:   %s\n", gasPrice.String())
	fmt.Printf("Tx Hash:     %s\n", txHash.Hex())
	fmt.Printf("Calldata:    %s\n", hex.EncodeToString(calldata))

	// Request MPC signature
	txID := uuid.New().String()
	done := make(chan *event.SigningResultEvent, 1)

	err = mpcClient.OnSignResult(func(evt event.SigningResultEvent) {
		if evt.TxID != txID {
			return
		}
		done <- &evt
	})
	if err != nil {
		fmt.Fprintf(os.Stderr, "Failed to subscribe: %v\n", err)
		os.Exit(1)
	}

	fmt.Println("\nRequesting MPC signature...")
	err = mpcClient.SignTransaction(&types.SignTxMessage{
		KeyType:             types.KeyTypeSecp256k1,
		WalletID:            walletID,
		NetworkInternalCode: "ethereum",
		TxID:                txID,
		Tx:                  txHash.Bytes(),
	})
	if err != nil {
		fmt.Fprintf(os.Stderr, "Failed to send signing request: %v\n", err)
		os.Exit(1)
	}

	// Wait for signature
	var sigResult *event.SigningResultEvent
	select {
	case sigResult = <-done:
	case <-time.After(120 * time.Second):
		fmt.Fprintln(os.Stderr, "Timeout waiting for MPC signature")
		os.Exit(1)
	}

	if sigResult.ErrorReason != "" {
		fmt.Fprintf(os.Stderr, "MPC signing failed: %s (%s)\n", sigResult.ErrorReason, sigResult.ErrorCode)
		os.Exit(1)
	}

	fmt.Printf("\nMPC Signature received:\n")
	fmt.Printf("  R: %s\n", hex.EncodeToString(sigResult.R))
	fmt.Printf("  S: %s\n", hex.EncodeToString(sigResult.S))
	fmt.Printf("  V: %s\n", hex.EncodeToString(sigResult.SignatureRecovery))

	// Reconstruct the signed transaction - need exactly 65 bytes: R(32) || S(32) || V(1)
	sig65 := make([]byte, 65)
	copy(sig65[0:32], padTo32(new(big.Int).SetBytes(sigResult.R)))
	copy(sig65[32:64], padTo32(new(big.Int).SetBytes(sigResult.S)))
	if len(sigResult.SignatureRecovery) > 0 {
		sig65[64] = sigResult.SignatureRecovery[0]
	}

	signedTx, err := tx.WithSignature(londonSigner, sig65)
	if err != nil {
		fmt.Fprintf(os.Stderr, "Failed to attach signature: %v\n", err)
		os.Exit(1)
	}

	// Verify the sender matches MPC wallet
	sender, err := ethtypes.Sender(londonSigner, signedTx)
	if err != nil {
		fmt.Fprintf(os.Stderr, "Failed to recover sender: %v\n", err)
		os.Exit(1)
	}
	fmt.Printf("\nRecovered sender: %s\n", sender.Hex())

	if sender != mpcAddr {
		// Try with V+1 (recovery bit adjustment)
		sig65alt := make([]byte, 65)
		copy(sig65alt, sig65)
		sig65alt[64] = sig65[64] ^ 1
		signedTx2, _ := tx.WithSignature(londonSigner, sig65alt)
		sender2, err2 := ethtypes.Sender(londonSigner, signedTx2)
		if err2 == nil && sender2 == mpcAddr {
			signedTx = signedTx2
			sender = sender2
			fmt.Printf("Corrected sender: %s\n", sender.Hex())
		} else {
			fmt.Fprintf(os.Stderr, "WARNING: Recovered sender %s != MPC wallet %s\n", sender.Hex(), mpcAddr.Hex())
			fmt.Fprintf(os.Stderr, "The MPC public key may not match the expected address.\n")

			// Recover the actual public key from the signature for debugging
			debugSig := make([]byte, 65)
			copy(debugSig, sig65)
			pubKey, err := crypto.Ecrecover(txHash.Bytes(), debugSig)
			if err == nil {
				addr := common.BytesToAddress(crypto.Keccak256(pubKey[1:])[12:])
				fmt.Fprintf(os.Stderr, "Actual address from signature: %s\n", addr.Hex())
			}
			os.Exit(1)
		}
	}

	// Broadcast
	fmt.Println("\nBroadcasting transaction...")
	err = ethClient.SendTransaction(context.Background(), signedTx)
	if err != nil {
		fmt.Fprintf(os.Stderr, "Failed to broadcast: %v\n", err)
		os.Exit(1)
	}

	fmt.Printf("\nTransaction broadcast!\n")
	fmt.Printf("Tx Hash: %s\n", signedTx.Hash().Hex())
	fmt.Println("\nWaiting for confirmation...")

	// Wait for receipt
	for i := 0; i < 60; i++ {
		receipt, err := ethClient.TransactionReceipt(context.Background(), signedTx.Hash())
		if err == nil {
			fmt.Printf("\nTransaction confirmed!\n")
			fmt.Printf("Block:   %d\n", receipt.BlockNumber.Uint64())
			fmt.Printf("Status:  %d (1=success)\n", receipt.Status)
			fmt.Printf("Gas:     %d\n", receipt.GasUsed)
			return
		}
		time.Sleep(2 * time.Second)
	}
	fmt.Println("Timeout waiting for confirmation, but tx was broadcast")
}

func padTo32(n *big.Int) []byte {
	b := n.Bytes()
	if len(b) >= 32 {
		return b[:32]
	}
	padded := make([]byte, 32)
	copy(padded[32-len(b):], b)
	return padded
}
