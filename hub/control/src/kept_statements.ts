//  a database that prepares each statement once. The hub asks the same few
//  hundred questions over and over, and preparing one costs more than
//  asking it: with forty people walking about it was a third of the hub's
//  work.
//
//  Safe as long as statements are only used through get(), all() and run(),
//  which are done with a statement by the time they return. iterate() isn't,
//  so a kept statement refuses it (prepare one with prepareAlone()).
import { DatabaseSync, type StatementSync } from 'node:sqlite';

//  statements with a list of any length in them ("IN (?, ?, ?)") come in many
//  forms, so the one unused for longest goes once there are this many
const MostKept = 1500;

export class KeptStatements extends DatabaseSync {
    private kept = new Map<string, StatementSync>();

    override prepare(sql: string): StatementSync {
        const had = this.kept.get(sql);
        if(had) {
            //  the last used go to the back of the line, once it matters
            if(this.kept.size > MostKept / 2) {
                this.kept.delete(sql);
                this.kept.set(sql, had);
            }
            return had;
        }
        const statement = super.prepare(sql);
        statement.iterate = () => {
            throw new Error('a kept statement can\'t be iterated: use prepareAlone()');
        };
        this.kept.set(sql, statement);
        if(this.kept.size > MostKept) {
            this.kept.delete(this.kept.keys().next().value!);
        }
        return statement;
    }

    prepareAlone(sql: string): StatementSync {
        return super.prepare(sql);
    }

    //  how many are kept, and none any more: after a change to the tables
    get keptCount() {
        return this.kept.size;
    }

    forgetStatements() {
        this.kept.clear();
    }
}
