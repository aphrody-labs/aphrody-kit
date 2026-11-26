// Package gokit provides zero-dependency Go wire framing matching aphrody-corelib.
package gokit

import (
	"encoding/binary"
	"errors"
	"math/bits"
)

const (
	// FrameHeaderSize is the fixed size in bytes of an Aphrody wire FrameHeader.
	FrameHeaderSize = 24
	// FrameVersion is the wire protocol version supported by this package.
	FrameVersion uint16 = 1

	wyK0 uint64 = 0xa0761d6478bd642f
	wyK1 uint64 = 0xe7037ed1a0b428db
	wyK2 uint64 = 0x8ebc6af09c88c6e3
)

var (
	// ErrInvalidFrame indicates a malformed or tampered wire frame.
	ErrInvalidFrame = errors.New("invalid aphrody wire frame")
)

func wyMix(a, b uint64) uint64 {
	hi, lo := bits.Mul64(a, b)
	return lo ^ hi
}

// Wyhash64 computes the deterministic 64-bit hash bit-exact with aphrody_corelib::wyhash64.
func Wyhash64(data []byte, seed uint64) uint64 {
	acc := seed ^ wyMix(seed^wyK0, wyK1)
	i := 0
	for ; i+8 <= len(data); i += 8 {
		word := binary.LittleEndian.Uint64(data[i : i+8])
		acc = wyMix(acc^word, wyK1)
	}
	if rem := data[i:]; len(rem) > 0 {
		var tail [8]byte
		copy(tail[:], rem)
		acc = wyMix(acc^binary.LittleEndian.Uint64(tail[:]), wyK2)
	}
	return wyMix(acc^uint64(len(data)), wyK0)
}

// EncodeFrame serializes a FrameHeader followed by payload.
func EncodeFrame(payload []byte, flags uint16) []byte {
	out := make([]byte, FrameHeaderSize+len(payload))
	copy(out[0:4], "APHR")
	binary.LittleEndian.PutUint16(out[4:6], FrameVersion)
	binary.LittleEndian.PutUint16(out[6:8], flags)
	binary.LittleEndian.PutUint32(out[8:12], uint32(len(payload)))
	binary.LittleEndian.PutUint64(out[16:24], Wyhash64(payload, uint64(flags)))
	copy(out[FrameHeaderSize:], payload)
	return out
}

// VerifyFrame validates header magic, version, length, and Wyhash64 checksum.
func VerifyFrame(frame []byte) ([]byte, uint16, error) {
	if len(frame) < FrameHeaderSize || string(frame[0:4]) != "APHR" {
		return nil, 0, ErrInvalidFrame
	}
	if binary.LittleEndian.Uint16(frame[4:6]) != FrameVersion {
		return nil, 0, ErrInvalidFrame
	}
	flags := binary.LittleEndian.Uint16(frame[6:8])
	payloadLen := int(binary.LittleEndian.Uint32(frame[8:12]))
	payload := frame[FrameHeaderSize:]
	if len(payload) != payloadLen {
		return nil, 0, ErrInvalidFrame
	}
	expected := binary.LittleEndian.Uint64(frame[16:24])
	if Wyhash64(payload, uint64(flags)) != expected {
		return nil, 0, ErrInvalidFrame
	}
	return payload, flags, nil
}
