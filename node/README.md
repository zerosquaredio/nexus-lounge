# Resource node

A resource node is a small program you run on your own machine. It
connects to a Cyberspace Framework hub through a tunnel and serves files
from folders you choose. The hub shows them to you alone, beside you on its
map. Nothing on your machine is opened to the internet: only the hub
reaches the node, through the tunnel.

This is step 1 of resource nodes ([the spec](../docs/development/resource_node.md),
[the build plan](../docs/development/build_resource_nodes.md)): storage for
its owner. Sharing with others, compute and agents come later.

## What you need

- [Node.js](https://nodejs.org/) 24 or newer.
- The tunnel agent, frpc, from [frp's releases](https://github.com/fatedier/frp/releases),
  the same version the hub runs.
- A node on the hub: on your profile on the hub's site (`/me`), under
  **Your node**, ask for one. Once the hub's admin approves it, press **New
  token** there and save the agent config it shows. That file holds your
  node's password on the hub: keep it private.

## Setting it up

1. Get this folder (`node/` in the repository). It needs nothing installed
   besides Node.js.
2. Write `node.json` beside it:

   ```json
   {
       "name": "anasnode",
       "domain": "hub.cyberspace.nexus",
       "owner": "did:plc:your-did",
       "folders": [
           { "name": "art", "path": "D:/Art" },
           { "name": "models", "path": "D:/3D/Exports" }
       ]
   }
   ```

   - `name` is your node's name on the hub, and `domain` the hub's.
   - `owner` is your DID, as your profile on the hub shows it.
   - Each folder has a short name, shown before its files' paths, and its
     path on your machine. The node only reads them.
   - `port` (8830 unless you say) is where it listens, on 127.0.0.1 only.
     If you change it, give the same port to the agent config
     (`localPort`). `rescanSeconds` (60) is how often it looks at the
     folders again.
3. Start the node, then the tunnel agent:

   ```sh
   node src/main.ts node.json
   frpc -c anasnode-agent.toml
   ```

Within a few minutes, your profile on the hub says how many files it
listed.

## What it serves, and what it leaves out

- Every file in your folders and the folders inside them (up to 16 deep,
  and 10,000 files), named by its SHA-256.
- **Left out:** hidden files (names starting with `.`), system files
  (`desktop.ini`, `Thumbs.db`), and anything reached through a link or
  shortcut, so nothing outside your folders is served.
- The hub opens PNG and JPEG pictures (up to 2 MB), text (256 KB), ANSI
  art (`.ans`, 64 KB) and GLB models (8 MB). Other files are listed but
  can't be opened yet.
- The hub keeps copies of files you've opened, and of small ones, in a
  cache of its own, so they still open while your machine is off. A file
  you remove from your folders leaves the hub's cache within a few minutes
  of the node's next look; removing your node from your profile deletes
  everything the hub kept of it.

## Tests

```sh
npm test
```
