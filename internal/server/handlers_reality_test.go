package server

import "testing"

func TestNormalizeRealityHost(t *testing.T) {
	valid := []struct{ in, want string }{
		{"", ""},
		{"   ", ""},
		{" Relay.Example.COM ", "relay.example.com"},
		{"1.2.3.4", "1.2.3.4"},
		{"2001:DB8::1", "2001:db8::1"},
		{"[2001:db8::1]", "2001:db8::1"},
	}
	for _, tc := range valid {
		got, err := normalizeRealityHost(tc.in)
		if err != nil || got != tc.want {
			t.Fatalf("normalizeRealityHost(%q) = %q, %v; want %q", tc.in, got, err, tc.want)
		}
	}

	invalid := []string{
		"https://relay.example.com",
		"relay.example.com:443",
		"relay.example.com/path",
		"[2001:db8::1]:443",
		"bad host",
		"foo..bar",
	}
	for _, in := range invalid {
		if got, err := normalizeRealityHost(in); err == nil {
			t.Fatalf("normalizeRealityHost(%q) unexpectedly accepted as %q", in, got)
		}
	}
}
