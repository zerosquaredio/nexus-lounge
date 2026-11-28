# Build Spec: Checking a Program's Source

Status: Built (2026-11-28), on no hub yet; decided as recommended
Last updated: 2026-11-28

Live objects round two, first part. A program is published as a
WebAssembly module, which nobody can read, with its source, which people
can. Today the object's page shows the source as its author's word, and
says so ([build_live_object_slice.md](build_live_object_slice.md) §1). The
compute spec (§2.6) asks for more: the hub marks a program **built from its
source** when building the source the same way gives exactly the published
module, and says so when it doesn't. This spec is that check.

## 1. What there is now

- A program's asset record has two versions: the module (`program`) and
  one source file (`source`, plain text, at most 256 KB).
- The manifest has `fetch`, `values` and `credit`. The build spec planned a
  `source` entry saying how to build it (language, compiler, command line);
  it was never built.
- **A gap found while writing this:** the weather program is two files,
  `weather.ts` and `json.ts`, and a record carries only one. test2
  publishes `weather.ts` alone, so the source on its object's page is
  incomplete, and couldn't be rebuilt by anyone. (In
  [known_bugs.md](known_bugs.md).)
- The weather program already builds reproducibly: the same source and
  AssemblyScript 0.28.20 give the same bytes, every time
  (`programs/weather/README.md`).

## 2. Decisions for the owner

### Decision 1: a source of several files

Each file is a `source` version of its own, with its file name in a new
optional `name` field (such as `json.ts`). At most 7 files (a record holds
8 versions, one the module), 256 KB together. The object's page shows each
file under its name.

*Recommended.* The alternative, one file per program, would mean every
program's author pasting their files together, and our weather program
changing to fit.

### Decision 2: how to build it, said in the manifest

A new optional `build` in the manifest:

```json
"build": {
  "compiler": "assemblyscript@0.28.20",
  "entry": "weather.ts",
  "options": ["-O3", "--runtime", "stub", "--use", "abort=", "--maximumMemory", "16", "--exportStart", "_initialize"]
}
```

Not a command line: a compiler from the hub's list, the file to start
from, and options, each checked against the options the hub allows for
that compiler (nothing that names files, writes output, or loads plugins:
the hub adds the output itself).

*Recommended.* A command line would have to be parsed and trusted; this
can be checked word by word.

### Decision 3: when the hub builds it

**When the admin vets the program**, with `hubctl program check <hash>`:
the hub builds the source as the manifest says and compares the hash with
the module's. The result is kept, shown on the object's page, and shown to
the admin as part of vetting (with the other checks, in the hub admin
guide). Not on its own, for every program a board publishes.

*Recommended,* until the outside security review (already on your to-do
list) covers the compiler too. A compiler is a large program; running it
on anyone's source automatically is a bigger door than running it on
programs the admin is already looking at. The alternative, building every
program as it's read, can follow once reviewed.

### Decision 4: how it runs

- **The compiler:** the hub ships one, AssemblyScript at the exact version
  the weather program uses, installed from the hub's lockfile like its
  other dependency. Other compilers and versions are added the same way,
  one at a time. (`compute.compilers` in the hub's config lists the ones
  the admin allows, defaulting to the one shipped.)
- **Its limits:** a separate process, in a new empty directory holding only
  the source's files; Node's permission model lets it read and write only
  there and start nothing else; 60 seconds and 512 MB at most. Nothing is
  run of what it builds: the module is only hashed.
  *As built:* better than a directory, the files go to the compiler from
  memory and the module comes back the same way, so the process may read
  only the compiler's own files and write nothing at all. Node 24's
  permission model doesn't limit the network, so the other half of the
  defence is that nothing of the source's can run as JavaScript: only `.ts`
  files, only options on the hub's list (no plugins, no config file, no
  paths), and the compiler is given no file but the source's.
- **The answer:** the hash matches (**built from its source**), it doesn't
  (**doesn't match its source**, with the two hashes), or it couldn't be
  built (the compiler's first lines of errors, cut short).

*Recommended.*

### Decision 5: what the object's page says

| Result | The page says |
|---|---|
| Matches | "Built from its source: checked on 28 November 2026, with assemblyscript 0.28.20." |
| Doesn't match | "This program doesn't match its source: building it gives a different module. The source shown may not be what runs." |
| Couldn't be built | "Its source couldn't be built here, so it may not be what runs." |
| Not checked | As now: "The source is its author's word: this hub hasn't built it." |

A program that doesn't match its source can still be vetted and run: the
admin decides, as now. The page just says so.

*Recommended.*

## 3. Stages

1. **Several source files:** the `name` field in the Lexicon, the fork
   publishing a program's files (`source` as a list of paths), the hub
   reading and showing them. test2 publishes the weather program's two
   files.
   *Built 2026-11-28 (the hub; fork `2833074c`; the vision repo's
   Lexicons), but for test2, which waits for its next board image.*
2. **The recipe:** `build` in the Lexicon and the fork's manifest; the hub
   reads and checks it. *Built 2026-11-28 (fork `6f128b46`).*
3. **The check:** the compiler in the hub, the sandboxed build,
   `hubctl program check`, the result kept. *Built 2026-11-28
   (`source_check.ts`, `source_build_worker.ts`): the weather program's two
   files build into exactly its published module in under a second.
   `hubctl program check` also takes `--bbs NAME` for a program not yet
   vetted, which the hub doesn't otherwise fetch: its source is fetched to
   be checked, not kept.*
4. **Showing it:** the object's page; the hub admin guide's vetting steps.
   *Built 2026-11-28.*

Each with tests: the weather program checked and matching; a source
changed by one character, not matching; options outside the list, a
missing entry file, a compiler not on the list and a build that runs too
long, refused.

## 4. Open questions

- Whether a check is done again when the hub's compiler is upgraded (a
  newer AssemblyScript may build the same source differently). Proposed:
  results name the compiler version, and stay valid for it.
- Other languages (Rust, C, Go through their WebAssembly compilers) need
  far larger compilers; they wait for someone wanting them.
