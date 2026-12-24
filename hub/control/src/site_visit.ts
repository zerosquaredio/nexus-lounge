//  One request to the hub's site as its groups of addresses are asked about it
//  in turn (site.ts, handle): each answers it, or says it isn't one of theirs.
import type { IncomingMessage, ServerResponse } from 'node:http';
import type { WebSession } from './signin.ts';

export interface Visit {
    readonly req: IncomingMessage;
    readonly res: ServerResponse;
    readonly url: URL;
    //  the address asked for, a board's call by its own path
    readonly path: string;
    //  the session's cookie, and who it is, where signed in
    readonly token: string | undefined;
    readonly who: WebSession | null;
}

//  a form sent to it, already read
export interface FormVisit extends Visit {
    readonly form: URLSearchParams;
}

export const NotMine = Symbol('not mine');
export type Answered = void | typeof NotMine;
