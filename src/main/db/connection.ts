import Database from 'better-sqlite3'
import { drizzle, type BetterSQLite3Database } from 'drizzle-orm/better-sqlite3'
import { migrations } from './migrations'
import * as schema from './schema'

export interface Db {
  /** Drizzle（型付きクエリ用） */
  orm: BetterSQLite3Database<typeof schema>
  /** 生の better-sqlite3 ハンドル（FTS などの生 SQL 用） */
  sqlite: Database.Database
}

export function openDb(file: string): Db {
  const sqlite = new Database(file)
  sqlite.pragma('journal_mode = WAL')
  sqlite.pragma('foreign_keys = ON')
  const current = sqlite.pragma('user_version', { simple: true }) as number
  for (let v = current; v < migrations.length; v++) {
    sqlite.transaction(() => {
      sqlite.exec(migrations[v])
      sqlite.pragma(`user_version = ${v + 1}`)
    })()
  }
  return { orm: drizzle(sqlite, { schema }), sqlite }
}
