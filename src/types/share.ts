export type Permission = "owner" | "edit" | "comment" | "view"

export interface ShareUser {
  id: string
  name: string | null
  email: string
  avatarUrl: string | null
}

export interface DraftShare {
  id: string
  draftId: string
  userId: string | null
  permission: string
  token: string | null
  expiresAt: number | null
  createdAt: number
  user: ShareUser | null
}

export interface SharedDraftMeta {
  id: string
  title: string
  updatedAt: number
  blockCount: number
  permission: string
  owner: {
    name: string | null
    email: string | null
    avatarUrl: string | null
  }
}
