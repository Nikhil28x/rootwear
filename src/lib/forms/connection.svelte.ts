/**
 * Whether the last enhanced form post failed to reach the server at all — a
 * dropped connection on a phone, a tunnel, airplane mode. Browser-only state
 * (only ever written from a submit handler), so a module singleton is safe.
 */
export const connection = $state({ lost: false });
