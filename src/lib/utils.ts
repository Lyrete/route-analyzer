export { cn } from "cn"

/** Message of a caught error, for showing to the user. */
export const errorMessage = (e: unknown): string => (e instanceof Error ? e.message : String(e))
