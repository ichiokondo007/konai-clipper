/** PRAGMA user_version の値 N → migrations[N-1] を順に適用する。既存要素は変更せず、末尾に追加すること。 */
export const migrations: string[] = [
  `
CREATE TABLE items (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  kind TEXT NOT NULL,
  title TEXT NOT NULL,
  text TEXT,
  html TEXT,
  rtf TEXT,
  lang TEXT,
  image_path TEXT,
  thumb_path TEXT,
  width INTEGER,
  height INTEGER,
  file_paths TEXT,
  content_hash TEXT NOT NULL,
  search_text TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL,
  last_used_at INTEGER NOT NULL,
  is_snippet INTEGER NOT NULL DEFAULT 0,
  is_pinned INTEGER NOT NULL DEFAULT 0,
  deleted_at INTEGER
);
CREATE UNIQUE INDEX items_live_hash ON items(content_hash) WHERE deleted_at IS NULL;
CREATE INDEX items_last_used ON items(last_used_at DESC);
CREATE VIRTUAL TABLE items_fts USING fts5(search_text, content='items', content_rowid='id', tokenize='trigram');
CREATE TRIGGER items_ai AFTER INSERT ON items BEGIN
  INSERT INTO items_fts(rowid, search_text) VALUES (new.id, new.search_text);
END;
CREATE TRIGGER items_ad AFTER DELETE ON items BEGIN
  INSERT INTO items_fts(items_fts, rowid, search_text) VALUES ('delete', old.id, old.search_text);
END;
CREATE TRIGGER items_au AFTER UPDATE OF search_text ON items BEGIN
  INSERT INTO items_fts(items_fts, rowid, search_text) VALUES ('delete', old.id, old.search_text);
  INSERT INTO items_fts(rowid, search_text) VALUES (new.id, new.search_text);
END;
`,
  `
ALTER TABLE items ADD COLUMN category TEXT;
CREATE INDEX items_category ON items(category, is_snippet) WHERE deleted_at IS NULL;
`,
  `
CREATE TABLE folders (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  parent_id INTEGER REFERENCES folders(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE UNIQUE INDEX folders_sibling_name ON folders(IFNULL(parent_id, 0), name COLLATE NOCASE);
ALTER TABLE items ADD COLUMN folder_id INTEGER REFERENCES folders(id) ON DELETE SET NULL;
`,
  // 履歴の並び（ピンが先、新しい順）をソートなしで返す
  `
CREATE INDEX items_history_order ON items(is_pinned DESC, last_used_at DESC, id DESC) WHERE deleted_at IS NULL AND is_snippet = 0;
`
]
