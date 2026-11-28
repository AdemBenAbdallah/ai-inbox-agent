// Minimal D1Database stand-in over node:sqlite, so the real SQL (budget, rate limits)
// runs in unit tests with the project's migrations applied.
import { readdirSync, readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";

type Row = Record<string, unknown>;

class Stmt {
  constructor(
    private db: DatabaseSync,
    private sql: string,
    private params: unknown[] = [],
  ) {}
  bind(...params: unknown[]) {
    return new Stmt(this.db, this.sql, params);
  }
  private args() {
    return this.params.map((p) => (p === undefined ? null : typeof p === "boolean" ? Number(p) : p)) as (string | number | null)[];
  }
  async first<T = Row>(): Promise<T | null> {
    return ((this.db.prepare(this.sql).get(...this.args()) as T | undefined) ?? null);
  }
  allSync<T = Row>() {
    return { results: this.db.prepare(this.sql).all(...this.args()) as T[], success: true, meta: {} };
  }
  async all<T = Row>() {
    return this.allSync<T>();
  }
  async run() {
    const s = this.db.prepare(this.sql);
    if (/\breturning\b/i.test(this.sql)) return { results: s.all(...this.args()), success: true, meta: {} };
    s.run(...this.args());
    return { results: [], success: true, meta: {} };
  }
}

export function createTestD1() {
  const db = new DatabaseSync(":memory:");
  for (const f of readdirSync("migrations").sort()) db.exec(readFileSync(`migrations/${f}`, "utf8"));
  const d1 = {
    prepare: (sql: string) => new Stmt(db, sql),
    // Synchronous inside, like D1: batches never interleave.
    async batch(stmts: Stmt[]) {
      db.exec("BEGIN");
      try {
        const out = [];
        for (const s of stmts) out.push(s.allSync());
        db.exec("COMMIT");
        return out;
      } catch (e) {
        db.exec("ROLLBACK");
        throw e;
      }
    },
  };
  return d1 as unknown as D1Database;
}
