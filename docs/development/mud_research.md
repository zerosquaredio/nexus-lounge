# MUDs for portals: research notes

Gathered 2026-12-02, for "straight into a portal's world": a
cyberpunk-themed MUD a board hosts, reached through a portal, and later
by MUD clients directly. Web research. Points marked unverified haven't
been checked first-hand.

## Candidates, best fit first

| Name | Engine and licence | State | Connections | Hub identity |
|---|---|---|---|---|
| **AwakeMUD CE** ([repo](https://github.com/luciensadi/AwakeMUD)), Shadowrun setting | C++, from CircleMUD and DikuMUD. Their licences: **non-commercial** (no fees, no paid perks); modified source published; Diku, Circle and AwakeMUD credited on the login screen and in `credits`; Diku asks to be told of new servers | A complete game, very active (last change 2026-11-20); MySQL | Plain telnet only | Its own accounts; tying them to ours means changing the C++ |
| **Evennia** ([repo](https://github.com/evennia/evennia)) with our own world | Python, BSD | No cyberpunk game ready; the world would be ours to write | Telnet, telnet over TLS, SSH, and a browser client (WebSocket) | Its login can be replaced, so the hub's sign-on is realistic |
| CyberpunkMUD ([repo](https://github.com/david-productdesign/CyberpunkMUD)) | JavaScript (Bun), MIT | Early: moving, objects, chat; no combat or NPCs | SSH only | Plausible; too thin to trial |
| cyberMUD ([repo](https://github.com/FLWFTW/cyberMUD)) | C (SocketMUD), GPL-3.0 | An engine skeleton, abandoned 2019 | Its own web client | Code changes |
| Sindome | MOO | Its game code isn't available | – | – |

## How MUD clients connect securely

| Client | Telnet | Telnet over TLS | SSH | WebSocket |
|---|---|---|---|---|
| Mudlet | Yes | Yes ("Secure" on the profile; `telnets://` links) | No | No |
| TinTin++ | Yes | Yes (`#ssl`, with GnuTLS) | Only by running `ssh` as a session, losing GMCP | No |
| MUSHclient | Yes | Only through stunnel (unverified: one source says it does) | No | No |
| Blightmud | Yes | Yes | No | No |
| Web clients | via a proxy | – | No | Yes |

- **SSH isn't realistic for MUD clients.** Running `ssh` as a tunnel works
  in a plain terminal, but loses GMCP, MSDP and the rest of telnet's
  negotiation, which Mudlet's maps and panels need.
- **Established MUDs offer telnet over TLS on a port of its own.** For
  example, Dune uses 6788 and Evennia 4003. Mudlet's MSSP example
  advertises a `TLS` port.

## Through the hub (frp)

- **`tcp`:** one public port per board. Simple.
- **`tcpmux`:** routes only by HTTP CONNECT, which MUD clients don't
  send. No use here.
- **`https`:** frps reads the hostname from the start of the TLS
  connection (SNI) and passes the encrypted stream through untouched, so
  one public port can serve `mud.<board>.<domain>` for every board.
  - Each board then needs its own certificate.
  - **Unverified:** that Mudlet and TinTin++ send SNI.
  - On 443 beside the web edge, this needs routing by hostname in front
    (Caddy layer4, or nginx `ssl_preread`); otherwise it needs a port of
    its own.

## Leaning

- **Telnet over TLS for clients, not SSH**, with plain telnet only inside
  the board's machine (stunnel or nginx in front, for a MUD with no TLS
  of its own). The browser terminal stays on WebSocket.
- **To trial:**
  - AwakeMUD CE, for a playable game soon. Its terms fit a hub with no
    paid perks.
  - Evennia, if going straight in with the hub identity matters more.

## Direction (decided 2026-12-02)

The first step is planned in [build_mud_trial.md](build_mud_trial.md).

**The MUD keeps its own login.** Players often have several characters, so
the MUD's login and characters stay as they are. The board or hub only
decides who reaches that login: people logged in to the board, or signed
in at the hub.

1. **The browser, first.** A portal opens the board's terminal, where the
   hub's sign-on logs them in. A door connects them to the MUD (a telnet
   bridge to `127.0.0.1`), and they get the MUD's own login screen. The MUD
   listens only inside the board's machine, so nothing reaches it but the
   board. No new ports, and no change to the MUD.
2. **MUD clients, later:** telnet over TLS. A gate on the board terminates
   TLS and asks for a **MUD key** before passing anything on:
   - The key is personal. People get it from the board (a menu) or the hub,
     and can revoke or replace it.
   - The right key passes the connection through to the MUD's login
     untouched, so GMCP and the rest of telnet's negotiation still work. A
     wrong key, or none, closes it. Mudlet can send the key on connect.
   - The gate knows which board user each connection is, whatever their
     characters, so revoking a key shuts them out.
   - It needs a public TLS port through the hub (see frp above).
