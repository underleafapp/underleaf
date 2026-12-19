// The website's API (sign-in, account, share links). Everything is in packages/accounts; this only hands requests on.
import { handleApi, type Env } from "../../packages/accounts/src/api"

export const onRequest = (context: { request: Request; env: Env }): Promise<Response> => handleApi(context.request, context.env)
