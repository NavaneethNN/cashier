/**
 * A guest or staff input that QR ordering rejects, with a message to show as it is.
 * Pure (no server-only import) so the guest page can use the same rules; server actions turn it
 * into a UserError with `asUserError` in `src/lib/qr/server.ts`.
 */
export class QrInputError extends Error {
  constructor(
    message: string,
    /** True when the menu or show changed under the guest (reload, then try again). */
    readonly stale = false,
  ) {
    super(message);
    this.name = "QrInputError";
  }
}
