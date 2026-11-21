/**
 * The cart lives behind a first-party cookie. A browser with cookies switched
 * off accepts every add and then shows an empty cart; say why instead.
 * Browser-only: `navigator` is undefined on the server, where this is false.
 */
export function cookiesBlocked(): boolean {
	return typeof navigator !== 'undefined' && navigator.cookieEnabled === false;
}

export const COOKIES_BLOCKED_MESSAGE =
	"Your browser is blocking cookies, and the cart needs one to remember what you've picked. Turn cookies on for this site, or open it in Safari or Chrome.";
