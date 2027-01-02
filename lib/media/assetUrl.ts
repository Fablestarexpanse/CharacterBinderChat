// What counts as a stored picture's address. Pure, shared by the browser and the server.
// A prefix test is not enough: "/api/assets/../secrets" starts right and leads to the key.

/** /api/assets/<64 hex>, with an optional ?query (a size) */
export const ASSET_URL = /^\/api\/assets\/[0-9a-f]{64}(\?[\w=&-]*)?$/;

/**
 * A picture address taken from a file somebody else made (a card, an archive, an agent):
 * kept only when it is a stored asset or an inline image. Any other address would be
 * fetched by the browser every time the character is shown, telling its owner who and when.
 */
export const importedPicture = (src: unknown): string | undefined =>
  typeof src === "string" && (ASSET_URL.test(src) || /^data:image\/(png|jpeg|gif|webp);base64,[A-Za-z0-9+/=]+$/.test(src)) ? src : undefined;
