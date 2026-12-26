declare module 'virtual:photo-knowledge' {
  const entries: readonly { id: string; name: string; summary: string; mistake: string | null; pass: number }[]
  export default entries
}
