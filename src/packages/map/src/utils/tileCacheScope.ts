/** owner 区分公共底图与带用户水印的底图，version 保留各版本号的边界。 */
export interface TileCacheScope {
  owner: string
  version: string
}

export interface TileSession {
  key: string
  private: boolean
  scope: TileCacheScope | null
  signal: AbortSignal
}
