import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);

function normalizeLibsqlRow(columns, row) {
  if (!row) return undefined;
  const out = {};
  for (let i = 0; i < columns.length; i += 1) {
    const val = row[i];
    out[columns[i]] = typeof val === 'bigint' ? Number(val) : val;
  }
  return out;
}

function createLibsqlRunner(executor) {
  return {
    async run(sql, params = []) {
      const res = await executor.execute({ sql, args: params });
      return {
        changes: Number(res.rowsAffected ?? 0),
        lastInsertRowid: res.lastInsertRowid !== undefined ? Number(res.lastInsertRowid) : 0
      };
    },
    async get(sql, params = []) {
      const res = await executor.execute({ sql, args: params });
      return normalizeLibsqlRow(res.columns || [], res.rows[0]);
    },
    async all(sql, params = []) {
      const res = await executor.execute({ sql, args: params });
      const cols = res.columns || [];
      return res.rows.map((row) => normalizeLibsqlRow(cols, row));
    }
  };
}

function createLocalSqliteWrapper(rawDb, driverName) {
  let txQueue = Promise.resolve();

  const runner = {
    async run(sql, params = []) {
      const res = rawDb.prepare(sql).run(...params);
      return {
        changes: Number(res?.changes ?? 0),
        lastInsertRowid: res?.lastInsertRowid !== undefined ? Number(res.lastInsertRowid) : 0
      };
    },
    async get(sql, params = []) {
      const row = rawDb.prepare(sql).get(...params);
      return row ? { ...row } : undefined;
    },
    async all(sql, params = []) {
      return rawDb.prepare(sql).all(...params).map((row) => ({ ...row }));
    }
  };

  return {
    driver: driverName,
    ...runner,
    async exec(sql) {
      rawDb.exec(sql);
    },
    async transaction(fn) {
      const next = txQueue.then(async () => {
        rawDb.exec('BEGIN IMMEDIATE');
        try {
          const result = await fn(runner);
          rawDb.exec('COMMIT');
          return result;
        } catch (err) {
          try {
            rawDb.exec('ROLLBACK');
          } catch {
            // Ignore rollback error if transaction was already aborted
          }
          throw err;
        }
      });
      txQueue = next.catch(() => {});
      return next;
    },
    async close() {
      rawDb.close();
    }
  };
}

function openNodeSqlite(DatabaseSync, resolvedPath) {
  const rawDb = new DatabaseSync(resolvedPath);
  rawDb.exec('PRAGMA foreign_keys = ON;');
  if (resolvedPath !== ':memory:') {
    rawDb.exec('PRAGMA journal_mode = WAL;');
  }
  return createLocalSqliteWrapper(
    {
      exec: (sql) => rawDb.exec(sql),
      prepare: (sql) => rawDb.prepare(sql),
      close: () => rawDb.close()
    },
    'node:sqlite'
  );
}

/**
 * Opens a unified async database client.
 * - Uses Turso (@libsql/client) when TURSO_DATABASE_URL is configured.
 * - Falls back to local SQLite (better-sqlite3 or Node's built-in node:sqlite) offline/in tests.
 */
export async function openDatabase(options = {}) {
  const config = typeof options === 'string' ? { sqlitePath: options } : options;
  const tursoUrl = config.tursoUrl ?? (config.sqlitePath === ':memory:' ? '' : process.env.TURSO_DATABASE_URL || '');
  const tursoAuthToken = config.tursoAuthToken ?? process.env.TURSO_AUTH_TOKEN;

  if (tursoUrl && tursoUrl.trim()) {
    const { createClient } = await import('@libsql/client');
    const client = createClient({
      url: tursoUrl.trim(),
      authToken: tursoAuthToken ? tursoAuthToken.trim() : undefined
    });
    const runner = createLibsqlRunner(client);

    try {
      await client.execute('PRAGMA foreign_keys = ON;');
    } catch {
      // Remote libSQL enforces foreign keys by default
    }

    return {
      driver: 'turso:@libsql/client',
      ...runner,
      async exec(sql) {
        await client.executeMultiple(sql);
      },
      async transaction(fn) {
        const tx = await client.transaction('write');
        try {
          const result = await fn(createLibsqlRunner(tx));
          await tx.commit();
          return result;
        } catch (err) {
          try {
            await tx.rollback();
          } catch {
            // Ignore rollback error if transaction already closed
          }
          throw err;
        }
      },
      async close() {
        client.close();
      }
    };
  }

  const sqlitePath = config.sqlitePath || './data/pcvl.sqlite';
  const resolved = sqlitePath === ':memory:' ? ':memory:' : path.resolve(sqlitePath);
  if (resolved !== ':memory:') {
    fs.mkdirSync(path.dirname(resolved), { recursive: true });
  }

  try {
    const BetterSqlite3 = require('better-sqlite3');
    const nativeDb = new BetterSqlite3(resolved);
    nativeDb.pragma('foreign_keys = ON');
    if (resolved !== ':memory:') {
      nativeDb.pragma('journal_mode = WAL');
    }
    return createLocalSqliteWrapper(nativeDb, 'better-sqlite3');
  } catch {
    const { DatabaseSync } = require('node:sqlite');
    return openNodeSqlite(DatabaseSync, resolved);
  }
}
