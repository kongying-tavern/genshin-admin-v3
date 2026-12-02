declare module 'virtual:git-info' {
  export const gitInfo: {
    readonly branch: string
    readonly commitHash: string
  }
}
