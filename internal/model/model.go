// Package model 定义面板的核心数据模型。
package model

import "strings"

// QuotaSpec 描述一个中转节点的流量配额。
type QuotaSpec struct {
	Enabled bool `json:"enabled"`
	// Period 取值为 daily / monthly / total。
	Period string `json:"period"`
	// Bytes 是周期内允许通过的流量（字节），0 表示不限。
	Bytes int64 `json:"bytes"`
	// Direction 取值为 total（双向合计）/ in（上行）/ out（下行）。
	Direction string `json:"direction"`
}

// RateSpec 描述限速（字节/秒）。
type RateSpec struct {
	Enabled bool  `json:"enabled"`
	InBps   int64 `json:"inBps"`
	OutBps  int64 `json:"outBps"`
}

// Node 是一个中转或本机落地节点。
type Node struct {
	ID         string `json:"id"`
	Name       string `json:"name"`
	Protocol   string `json:"protocol"`
	ListenPort int    `json:"listenPort"`
	TargetHost string `json:"targetHost"`
	TargetPort int    `json:"targetPort"`
	// UDP 表示是否同时转发 UDP（QUIC 类协议必须开启）。
	UDP bool `json:"udp"`
	// Enabled 为 false 时该节点不生成任何服务。
	Enabled bool `json:"enabled"`
	// LandingLink 是落地机原始的 v2rayN 链接。
	LandingLink string `json:"landingLink"`
	// SNI / Host 为生成客户端链接时使用的覆盖值（留空表示沿用原链接）。
	SNI  string `json:"sni,omitempty"`
	Host string `json:"host,omitempty"`

	// SubToken 是该节点的专属订阅令牌，用于公开订阅入口按令牌定位节点。
	SubToken string `json:"subToken,omitempty"`

	// Mode 为节点类型：link（粘贴落地机链接，默认）/ gost（GOST 原生代理服务）。
	// 空值视为 link，兼容历史节点。
	Mode string `json:"mode,omitempty"`
	// GostLocal 表示代理服务直接运行在安装本面板的机器上；false 表示远程落地。
	GostLocal bool `json:"gostLocal,omitempty"`
	// GostProtocol / GostTransport 分别是 GOST 的代理处理协议与传输通道。
	// 旧节点缺省时按 ss + tcp 处理。
	GostProtocol  string `json:"gostProtocol,omitempty"`
	GostTransport string `json:"gostTransport,omitempty"`
	// GostUsername / GostPassword 是 HTTP、SOCKS、Relay 等协议的凭据。
	// Shadowsocks 使用 GostCipher 作为加密方法、GostPassword 作为密码。
	GostUsername string `json:"gostUsername,omitempty"`
	GostCipher   string `json:"gostCipher,omitempty"`
	GostPassword string `json:"gostPassword,omitempty"`
	// GostPath 是 WebSocket / gRPC 等通道的服务路径。
	GostPath string `json:"gostPath,omitempty"`

	// ---- VLESS+REALITY 节点（Mode=="reality"，由 sing-box 引擎承载）----
	// RealityUUID 是客户端 UUID；RealityPriv/RealityPub 是服务端密钥对（base64url）。
	// RealityShortID 为 8 位 hex；RealitySNI 是伪装域名（同时作为 handshake 目标）。
	RealityUUID string `json:"realityUuid,omitempty"`
	// 注意：列表/详情接口在 buildView 中剥离此字段，仅存储层保留。
	RealityPriv    string `json:"realityPriv,omitempty"`
	RealityPub     string `json:"realityPub,omitempty"`
	RealityShortID string `json:"realityShortId,omitempty"`
	RealitySNI     string `json:"realitySni,omitempty"`
	// RealityIPMode 决定节点监听的地址族：空值或 auto 为双栈（兼容旧节点），
	// ipv4 只监听 0.0.0.0，ipv6 只监听 IPv6 并下发服务器的 IPv6 地址。
	RealityIPMode string `json:"realityIpMode,omitempty"`
	// RealityHost 是该节点专用的客户端连接域名或 IP；优先于全局服务器地址。
	// IP 被封后只需修改域名 DNS 解析，客户端链接无需更换。
	RealityHost string `json:"realityHost,omitempty"`
	// RealityOutMode 决定服务器访问目标网站的出站策略：auto 双栈（默认），
	// prefer_ipv6 优先使用 IPv6，失败或目标不支持时仍可回退 IPv4。
	RealityOutMode string `json:"realityOutMode,omitempty"`

	Quota QuotaSpec `json:"quota"`
	Rate  RateSpec  `json:"rate"`
	// ConnLimit 是并发连接数限制，0 表示不限。
	ConnLimit int `json:"connLimit"`
	// QuotaSince 是当前配额开始计数的起点（Unix 秒），用于面板侧流量核对与恢复。
	QuotaSince int64 `json:"quotaSince"`

	CreatedAt int64 `json:"createdAt"`
	UpdatedAt int64 `json:"updatedAt"`

	// TotalIn/TotalOut 是面板累计的流量（可重置）。
	TotalIn  uint64 `json:"totalIn"`
	TotalOut uint64 `json:"totalOut"`

	// CounterIn/CounterOut 是上次采样时引擎侧的累计计数原值（持久化，防面板重启后把
	// 引擎的整个生命周期计数重复累加进 TotalIn/Out）。CounterPid 记录引擎进程 pid：
	// pid 变化 = 引擎重启过，计数已归零，基线需重建。API 视图层剥离。
	CounterIn  uint64 `json:"counterIn"`
	CounterOut uint64 `json:"counterOut"`
	CounterPid int    `json:"counterPid"`
}

// ServiceNames 返回该节点在 gost 中对应的服务名。
// IsReality 判断节点是否由 sing-box 引擎承载。
func (n *Node) IsReality() bool { return n.Mode == "reality" }

// reality 节点的监听地址族取值。
const (
	IPModeAuto = "auto"
	IPModeIPv4 = "ipv4"
	IPModeIPv6 = "ipv6"
)

// NormalizeIPMode 归一化地址族取值："4"/"6" 简写与空值都归到常量，未知值视为 auto。
func NormalizeIPMode(v string) string {
	switch strings.ToLower(strings.TrimSpace(v)) {
	case "4", IPModeIPv4:
		return IPModeIPv4
	case "6", IPModeIPv6:
		return IPModeIPv6
	}
	return IPModeAuto
}

// IPModeListen 返回地址族对应的监听地址：ipv4 绑定 0.0.0.0，其余绑定 ::（双栈）。
func IPModeListen(mode string) string {
	if NormalizeIPMode(mode) == IPModeIPv4 {
		return "0.0.0.0"
	}
	return "::"
}

// reality 节点的出站策略取值。
const (
	OutModeAuto       = "auto"
	OutModePreferIPv6 = "prefer_ipv6"
)

// NormalizeOutMode 归一化出站策略，空值与未知值均视为自动双栈。
func NormalizeOutMode(v string) string {
	if strings.ToLower(strings.TrimSpace(v)) == OutModePreferIPv6 {
		return OutModePreferIPv6
	}
	return OutModeAuto
}

func (n *Node) ServiceNames() []string {
	if n.IsReality() {
		return nil
	}
	names := []string{TCPName(n.ID)}
	// GOST 本机落地只有 Shadowsocks 的 UDP 扩展会生成第二个服务；
	// 远程中转和普通链接仍按 UDP 开关生成第二个透传服务。
	if n.UDP && (!n.GostLocal || n.Mode != "gost" || n.GostProtocol == "" || n.GostProtocol == "ss") {
		names = append(names, UDPName(n.ID))
	}
	return names
}

// TCPName / UDPName / QuotaName / LimiterName / CLimiterName 是 gost 内的资源命名。
func TCPName(id string) string      { return "node-" + id + "-tcp" }
func UDPName(id string) string      { return "node-" + id + "-udp" }
func QuotaName(id string) string    { return "quota-" + id }
func LimiterName(id string) string  { return "limiter-" + id }
func CLimiterName(id string) string { return "climiter-" + id }

// Point 是一个小时粒度的流量点。
type Point struct {
	TS  int64  `json:"ts"`
	In  uint64 `json:"in"`
	Out uint64 `json:"out"`
}

// Live 是当前运行态信息（不落盘）。
type Live struct {
	CurrentConns uint64 `json:"currentConns"`
	TotalConns   uint64 `json:"totalConns"`
	TotalErrs    uint64 `json:"totalErrs"`
	// Running 表示 gost 中该节点的服务是否存在且处于运行状态。
	Running bool `json:"running"`
	// QuotaUsed/QuotaLimit 来自 gost 的配额计数（权威值，跨重启持久）。
	QuotaUsed  uint64 `json:"quotaUsed"`
	QuotaLimit uint64 `json:"quotaLimit"`
	// QuotaBlocked 表示流量超限导致服务被暂停。
	QuotaBlocked bool   `json:"quotaBlocked"`
	QuotaExpired bool   `json:"quotaExpired"`
	QuotaActive  bool   `json:"quotaActive"`
	QuotaUntil   int64  `json:"quotaUntil"`
	ServiceState string `json:"serviceState"`
}
