//  Builds a program's source, in a process of its own (source_check.ts
//  starts it with Node's permission model: it may read only the compilers'
//  files and this one, write nothing, and start nothing). The job comes on
//  stdin as JSON: { compiler: the URL of its API, entry, options, files: {
//  name: text } }; the answer goes to stdout as JSON: { module: base64 } or
//  { error: what the compiler said }. Files come from the job and the module
//  stays in memory: the compiler is given nothing else to read, and nowhere
//  to write.

const MaxErrorChars = 2000;

async function readStdin(): Promise<string> {
    const parts: Buffer[] = [];
    for await (const part of process.stdin) {
        parts.push(part as Buffer);
    }
    return Buffer.concat(parts).toString('utf8');
}

interface Job {
    compiler: string;
    entry: string;
    options: string[];
    files: Record<string, string>;
}

async function main(): Promise<void> {
    const job = JSON.parse(await readStdin()) as Job;
    const { main: asc } = (await import(job.compiler)) as {
        main: (
            argv: string[],
            api: Record<string, unknown>
        ) => Promise<{ error: Error | null }>;
    };
    let module: Uint8Array | null = null;
    let said = '';
    const result = await asc([job.entry, ...job.options, '--outFile', 'module.wasm'], {
        //  only the job's own files, by their names as given; nothing else
        //  (no asconfig.json, nothing from elsewhere)
        readFile: (name: string, base: string) =>
            '.' === base && Object.hasOwn(job.files, name) ? job.files[name] : null,
        writeFile: (name: string, contents: Uint8Array | string) => {
            if ('module.wasm' === name && 'string' !== typeof contents) {
                module = contents;
            }
        },
        listFiles: () => [],
        stdout: { write: () => true },
        stderr: {
            write: (text: string) => {
                said = (said + String(text)).slice(0, MaxErrorChars);
                return true;
            },
        },
    });
    if (result.error || !module) {
        process.stdout.write(
            JSON.stringify({ error: (said || result.error?.message || 'it built nothing').trim() })
        );
        return;
    }
    process.stdout.write(JSON.stringify({ module: Buffer.from(module).toString('base64') }));
}

main().catch(e => {
    process.stdout.write(JSON.stringify({ error: String((e as Error)?.message ?? e).slice(0, MaxErrorChars) }));
});
