import { join } from 'node:path'

export interface DataPaths {
  db: string
  settings: string
  images: string
  thumbs: string
}

/** userData 配下のファイル配置（electron に依存しない純関数。userData は呼び出し側が渡す） */
export function dataPaths(userData: string): DataPaths {
  return {
    db: join(userData, 'clipper.db'),
    settings: join(userData, 'settings.json'),
    images: join(userData, 'images'),
    thumbs: join(userData, 'thumbs')
  }
}
