//  The HJSON reader (hjson 3.2.2, MIT): galleries are written in HJSON,
//  JSON for people to edit, with comments (build_galleries.md). Only parse
//  is used.
declare module 'hjson' {
    export function parse(text: string): unknown;
    const Hjson: { parse(text: string): unknown };
    export default Hjson;
}
