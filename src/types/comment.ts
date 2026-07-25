export interface CommentAuthor {
  id: string
  name: string | null
  email: string
  avatarUrl: string | null
}

export interface DraftComment {
  id: string
  draftId: string
  blockId: string | null
  parentId: string | null
  author: CommentAuthor
  content: string
  resolvedAt: number | null
  resolvedBy: string | null
  createdAt: number
  updatedAt: number
}
