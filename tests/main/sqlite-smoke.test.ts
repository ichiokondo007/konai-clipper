import Database from 'better-sqlite3'
import { test, expect } from 'vitest'
test('better-sqlite3 loads under electron and supports FTS5 trigram', () => {
  const db = new Database(':memory:')
  db.exec(`CREATE VIRTUAL TABLE t USING fts5(x, tokenize='trigram')`)
  db.prepare('INSERT INTO t(x) VALUES (?)').run('議事録テンプレート')
  const rows = db.prepare(`SELECT x FROM t WHERE t MATCH ?`).all('"テンプレ"')
  expect(rows).toHaveLength(1)
})
