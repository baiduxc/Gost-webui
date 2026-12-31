package gostmgr

import (
	"strings"
	"testing"

	"gost-webui/internal/model"
)

func TestGostClientURLLegacySSDefaults(t *testing.T) {
	n := &model.Node{
		Mode:         "gost",
		Name:         "旧节点",
		GostCipher:   "aes-256-gcm",
		GostPassword: "secret",
	}
	got, err := GostClientURL(n, "2001:db8::1", 8388)
	if err != nil {
		t.Fatal(err)
	}
	if !strings.HasPrefix(got, "ss://") || !strings.Contains(got, "@[2001:db8::1]:8388") {
		t.Fatalf("unexpected SS URL: %s", got)
	}
}

func TestGostClientURLLayeredTransport(t *testing.T) {
	n := &model.Node{
		Mode:          "gost",
		GostLocal:     true,
		GostProtocol:  "socks5",
		GostTransport: "wss",
		GostUsername:  "alice",
		GostPassword:  "p@ss",
		GostPath:      "/edge",
	}
	got, err := GostClientURL(n, "proxy.example.com", 443)
	if err != nil {
		t.Fatal(err)
	}
	if !strings.HasPrefix(got, "socks5+wss://alice:p%40ss@proxy.example.com:443") || !strings.Contains(got, "path=%2Fedge") {
		t.Fatalf("unexpected layered URL: %s", got)
	}
}

func TestGostClientURLSSHUsesChannelPassword(t *testing.T) {
	n := &model.Node{
		Mode:          "gost",
		GostLocal:     true,
		GostProtocol:  "socks4",
		GostTransport: "ssh",
		GostUsername:  "alice",
		GostPassword:  "secret",
	}
	got, err := GostClientURL(n, "proxy.example.com", 2222)
	if err != nil {
		t.Fatal(err)
	}
	if !strings.HasPrefix(got, "socks4+ssh://alice:secret@proxy.example.com:2222") {
		t.Fatalf("SSH channel password missing from URL: %s", got)
	}
	services := BuildGostProxyServices(n, 2222)
	if len(services) != 1 || services[0].Handler.Auth != nil || services[0].Listener.Auth == nil || services[0].Listener.Auth.Password != "secret" {
		t.Fatalf("bad SSH channel auth: %#v", services)
	}
}

func TestDTLSCompatibilityDefaults(t *testing.T) {
	n := &model.Node{
		Mode:          "gost",
		GostLocal:     true,
		GostProtocol:  "relay",
		GostTransport: "dtls",
		GostUsername:  "u",
		GostPassword:  "p",
	}
	got, err := GostClientURL(n, "proxy.example.com", 9443)
	if err != nil {
		t.Fatal(err)
	}
	if !strings.Contains(got, "flightInterval=500ms") {
		t.Fatalf("DTLS client URL is missing flight interval: %s", got)
	}
	services := BuildGostProxyServices(n, 9443)
	if services[0].Listener.Metadata["flightInterval"] != "500ms" || services[0].Listener.Metadata["mtu"] != 1200 {
		t.Fatalf("DTLS listener is missing flight interval: %#v", services[0].Listener.Metadata)
	}
}

func TestValidateGostNodeRestrictions(t *testing.T) {
	tests := []struct {
		name string
		node model.Node
	}{
		{"raw remote", model.Node{Mode: "gost", GostProtocol: "relay", GostTransport: "icmp"}},
		{"udp http", model.Node{Mode: "gost", GostLocal: true, GostProtocol: "http", GostTransport: "udp"}},
		{"http2 wrong channel", model.Node{Mode: "gost", GostLocal: true, GostProtocol: "http2", GostTransport: "tls"}},
		{"ss over ssh", model.Node{Mode: "gost", GostLocal: true, GostProtocol: "ss", GostTransport: "ssh"}},
		{"udp addon collision", model.Node{Mode: "gost", GostLocal: true, GostProtocol: "ss", GostTransport: "quic", UDP: true}},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			if err := ValidateGostNode(&tt.node); err == nil {
				t.Fatal("expected validation error")
			}
		})
	}
}

func TestBuildConfigLocalAndRemoteGost(t *testing.T) {
	local := &model.Node{
		ID: "local", Mode: "gost", Enabled: true, GostLocal: true,
		ListenPort: 1443, GostProtocol: "socks5", GostTransport: "ws",
		GostUsername: "u", GostPassword: "p", GostPath: "/gost",
	}
	remote := &model.Node{
		ID: "remote", Mode: "gost", Enabled: true,
		ListenPort: 2443, TargetHost: "land.example.com", TargetPort: 443,
		GostProtocol: "relay", GostTransport: "quic", GostUsername: "u", GostPassword: "p",
	}
	cfg := BuildConfig([]*model.Node{local, remote}, BuildOptions{})
	if len(cfg.Services) != 2 {
		t.Fatalf("services = %d, want 2", len(cfg.Services))
	}
	ls := cfg.Services[0]
	if ls.Handler.Type != "socks5" || ls.Listener.Type != "ws" || ls.Forwarder != nil {
		t.Fatalf("bad local service: %#v", ls)
	}
	if ls.Handler.Auth == nil || ls.Handler.Auth.Username != "u" || ls.Listener.Metadata["path"] != "/gost" {
		t.Fatalf("bad local auth/metadata: %#v %#v", ls.Handler, ls.Listener)
	}
	rs := cfg.Services[1]
	if rs.Handler.Type != "udp" || rs.Listener.Type != "udp" || rs.Forwarder == nil || rs.Forwarder.Nodes[0].Addr != "land.example.com:443" {
		t.Fatalf("bad remote service: %#v", rs)
	}
}

func TestBuildConfigLocalShadowsocksUDP(t *testing.T) {
	n := &model.Node{
		ID: "ss", Mode: "gost", Enabled: true, GostLocal: true, UDP: true,
		ListenPort: 8388, GostProtocol: "ss", GostTransport: "tcp",
		GostCipher: "aes-256-gcm", GostPassword: "secret",
	}
	cfg := BuildConfig([]*model.Node{n}, BuildOptions{})
	if len(cfg.Services) != 2 {
		t.Fatalf("services = %d, want TCP+UDP", len(cfg.Services))
	}
	if cfg.Services[0].Handler.Type != "ss" || cfg.Services[1].Handler.Type != "ssu" || cfg.Services[1].Listener.Type != "udp" {
		t.Fatalf("unexpected SS services: %#v", cfg.Services)
	}
}

func TestBuildLandingGeneric(t *testing.T) {
	n := &model.Node{
		ID: "relay", Mode: "gost", TargetPort: 9443,
		GostProtocol: "relay", GostTransport: "grpc", GostUsername: "u", GostPassword: "p", GostPath: "/rpc",
	}
	yml, run, err := BuildLanding(n)
	if err != nil {
		t.Fatal(err)
	}
	for _, want := range []string{"type: relay", "type: grpc", "path: /rpc", "username: u"} {
		if !strings.Contains(yml, want) {
			t.Fatalf("missing %q in:\n%s", want, yml)
		}
	}
	if !strings.Contains(run, "relay+grpc://u:p@:9443") || !strings.Contains(run, "path=%2Frpc") {
		t.Fatalf("unexpected run command: %s", run)
	}
}

// UDP 中转必须开启 keepalive：gost 默认 keepalive=false 时回完一个包就关闭通道，
// QUIC 类协议（Hysteria2/TUIC）同一会话的后续报文会被丢弃。
func TestBuildConfigLinkUDPRelayKeepalive(t *testing.T) {
	n := &model.Node{
		ID: "hy2", Mode: "link", Enabled: true, UDP: true,
		ListenPort: 18443, TargetHost: "us.example.com", TargetPort: 443,
	}
	cfg := BuildConfig([]*model.Node{n}, BuildOptions{})
	var udpSvc, tcpSvc *Service
	for _, s := range cfg.Services {
		switch s.Listener.Type {
		case "udp":
			udpSvc = s
		case "tcp":
			tcpSvc = s
		}
	}
	if udpSvc == nil || tcpSvc == nil {
		t.Fatalf("需要 TCP + UDP 两个中转服务: %#v", cfg.Services)
	}
	if v, _ := udpSvc.Listener.Metadata["keepalive"].(bool); !v {
		t.Fatalf("UDP 中转必须开启 keepalive: %#v", udpSvc.Listener.Metadata)
	}
	if v, _ := udpSvc.Listener.Metadata["readBufferSize"].(int); v != 65535 {
		t.Fatalf("UDP 中转 readBufferSize = %v, want 65535", udpSvc.Listener.Metadata["readBufferSize"])
	}
	if tcpSvc.Listener.Metadata != nil {
		t.Fatalf("TCP 中转不应带 UDP 元数据: %#v", tcpSvc.Listener.Metadata)
	}
}
