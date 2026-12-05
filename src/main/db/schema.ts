import { sqliteTable, integer, text } from 'drizzle-orm/sqlite-core'

/** items テーブルの型付き定義（DDL の正は migrations.ts）。 */
export const items = sqliteTable('items', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  kind: text('kind').notNull(),
  title: text('title').notNull(),
  text: text('text'),
  html: text('html'),
  rtf: text('rtf'),
  lang: text('lang'),
  imagePath: text('image_path'),
  thumbPath: text('thumb_path'),
  width: integer('width'),
  height: integer('height'),
  filePaths: text('file_paths'),
  contentHash: text('content_hash').notNull(),
  searchText: text('search_text').notNull(),
  createdAt: integer('created_at').notNull(),
  lastUsedAt: integer('last_used_at').notNull(),
  isSnippet: integer('is_snippet').notNull().default(0),
  isPinned: integer('is_pinned').notNull().default(0),
  deletedAt: integer('deleted_at')
})
