# v8-lab

V8 exploit research lab for the **v8CTF** target `chrome-158`.

## Target facts (from google/security-research)

| Item | Value |
|---|---|
| Challenge | `chrome-158`, `nc chrome-158.v8ctf.ctfcompetition.com 1337` (kctf_pow + nsjail) |
| Chrome build | `158.0.8127.36` (chrome-for-testing linux64) |
| V8 branch | `branch-heads/15.8` (15.8.x) |
| Launch | `chrome --headless=new --no-sandbox ... <user supplied URL>` |
| Input filter | URL must match `^https?://[A-Za-z0-9.:/?%\-_+&=]*$` |
| Flag | `/flag/flag`, format `v8CTF{$unix_timestamp:$signature}` |
| Payout | $20,000, avg runtime < 1 min, >= 80% success |
| Rule note | starting M156 **every bug used must be first-reported by you** |

Because the challenge runs with `--no-sandbox`, the **OS/process** sandbox is gone
(so a successful exploit can call `open()/read()/write()` directly). But the
**V8 sandbox is still on** in this binary — verified empirically in CI:

```
Sandbox testing mode is enabled. Only sandbox violations will be reported...
Sandbox bounds: [0x3fff00000000,0x40ff00000000)
```

Consequence: in-cage arbitrary read/write is **not** enough. A submission needs
either

* a bug that yields an out-of-cage primitive (external pointer table, code
  pointer table, trusted space, JSDispatchTable, WasmCodePointerTable, ...), or
* two bugs: in-cage AAR/AAW **plus** a V8 sandbox escape.

That is exactly why the rules say bugs including "V8 sandbox" must be
first-reported, and why the reward is $20,000.

## Workflows

### `build-v8.yml`
Builds `d8` at a given V8 ref on GitHub-hosted runners (no local compilation).

* `x64` — arch-faithful artifact (target fidelity, runs on CI x86_64)
* `arm64` — runs natively on the Android device for fast iteration
* `variant` — `release` / `asan` / `debug` (debug = dcheck always on)

gn args mirror a Chrome-ish build: pointer compression + V8 sandbox enabled,
`v8_enable_object_print` / `v8_enable_disassembler` for exploit development.

### `test.yml`
Runs a PoC in two ways:

* `d8` job — pulls the `d8-*` artifact from a previous `build-v8` run and runs
  the PoC with `--allow-natives-syntax`
* `chrome` job — downloads the real `158.0.8127.36` binary, creates
  `/flag/flag` with a dummy flag, serves the PoC over local HTTP and launches
  Chrome with the exact challenge flags, then dumps chrome/http logs

## Layout

```
pocs/                 PoCs (one file per experiment)
triage/               notes: candidate bugs, reachability, exploitability
exploit/              final exploit that reads /flag/flag
```

## Status

* [x] CI build pipeline
* [x] Chrome 158.0.8127.36 harness reproduction
* [ ] bug hunt (see `triage/`)
* [ ] working exploit for `chrome-158`
