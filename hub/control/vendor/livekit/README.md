# LiveKit's browser client, as copied into the hub

Voice in places (`voice/space_voice.js`,
[build_voice.md](../../../../docs/development/build_voice.md) §2a) reaches
the hub's own LiveKit server with LiveKit's client library. This folder is
a copy of its one browser file, served by the hub from its own address and
loaded only when someone turns voice on. Nothing here is fetched from a
CDN or built: the browser runs the file as it is. The file is
self-contained (it imports nothing), makes no code from strings, and
reaches only the server it's given (its region lookup is for LiveKit's
cloud alone, which the hub never names).

| | |
|---|---|
| Package | [`livekit-client`](https://www.npmjs.com/package/livekit-client) on npm |
| Version | **2.26.3** |
| Licence | Apache 2.0: see `LICENSE`, copied from the package |
| Tarball | `livekit-client-2.26.3.tgz`, SHA-256 `b6a855c72ebdb865d02c50f7d82ade5df1515ad31dc3039f5cc425860ae936c9`, npm's own `shasum` `dc1304f824ae21180a8a9cfd5e1d06cd144928c0`, its integrity matching npm's |
| Copied | 2026-12-15 |

## The files

| File | What it is | SHA-256 as copied |
|---|---|---|
| `LICENSE` | The licence | `09e8a9bcec8067104652c168685ab0931e7868f9c8284b66f5ae6edae5f1130b` |
| `livekit-client.esm.mjs` | The library as a module (`dist/` in the package) | `0df1b4f87898a36c0ed2706875b633f4741b86032a5bdc6911958172917e4c8a` |
