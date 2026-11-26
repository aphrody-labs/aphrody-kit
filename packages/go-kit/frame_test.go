package gokit

import (
	"bytes"
	"testing"
)

func TestFrameRoundTripAndTamperRejection(t *testing.T) {
	payload := []byte("aphrody-go-wire-parity")
	wire := EncodeFrame(payload, 7)

	got, flags, err := VerifyFrame(wire)
	if err != nil {
		t.Fatalf("VerifyFrame failed: %v", err)
	}
	if flags != 7 {
		t.Fatalf("flags = %d, want 7", flags)
	}
	if !bytes.Equal(got, payload) {
		t.Fatalf("payload mismatch: got %q, want %q", got, payload)
	}

	wire[len(wire)-1] ^= 0x01
	if _, _, err := VerifyFrame(wire); err == nil {
		t.Fatal("expected tamper error, got nil")
	}
}
