/**
 * Cross-site form-post protection that in-app browsers can pass.
 *
 * SvelteKit's built-in check refuses every form post whose `Origin` header is
 * not exactly this site — including posts with NO Origin, or `Origin: null`.
 * Instagram's and Facebook's in-app browsers (and some Android WebViews) send
 * exactly that on perfectly same-site posts, so Add to cart / Buy now failed
 * there with a 403 while working in Safari and Chrome. The built-in check is
 * switched off (vite.config.ts, `csrf.trustedOrigins: ['*']`) and this one
 * runs instead.
 *
 * A post is refused only when the browser POSITIVELY says it came from
 * elsewhere, trying the strongest signal first:
 *   1. Sec-Fetch-Site — set by the browser, unforgeable by page script.
 *   2. Origin, when it is a real origin (not "null").
 *   3. Referer's origin.
 * A post with none of them is let through: a forged cross-site post would not
 * carry the cart cookie (SameSite=Lax) or the staff session (SameSite=Strict)
 * anyway, so there is nothing for it to act on.
 */
import type { RequestEvent } from '@sveltejs/kit';

const FORM_TYPES = ['application/x-www-form-urlencoded', 'multipart/form-data', 'text/plain'];
const UNSAFE = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

function isFormPost(request: Request): boolean {
	if (!UNSAFE.has(request.method)) return false;
	const type = (request.headers.get('content-type') ?? '').split(';', 1)[0].trim().toLowerCase();
	// No content type is treated like a form: browsers send one for every form.
	return type === '' || FORM_TYPES.includes(type);
}

function originOf(value: string | null): string | null {
	if (!value || value === 'null') return null;
	try {
		return new URL(value).origin;
	} catch {
		return null;
	}
}

/** The apex and www hosts are one shop; a post between them is not cross-site. */
function sameShop(origin: string, site: URL): boolean {
	if (origin === site.origin) return true;
	try {
		const other = new URL(origin);
		const strip = (host: string) => host.replace(/^www\./, '');
		return other.protocol === site.protocol && strip(other.host) === strip(site.host);
	} catch {
		return false;
	}
}

/** True when this request is a form post another site made. */
export function isCrossSiteFormPost(event: RequestEvent): boolean {
	const { request, url } = event;
	if (!isFormPost(request)) return false;

	const fetchSite = request.headers.get('sec-fetch-site');
	if (fetchSite === 'same-origin' || fetchSite === 'none') return false;
	if (fetchSite === 'cross-site') return true;
	// 'same-site' (www ↔ apex), or absent: decide on the origin below.

	const origin =
		originOf(request.headers.get('origin')) ?? originOf(request.headers.get('referer'));
	if (origin) return !sameShop(origin, url);

	// Nothing names another site: let it through (see the note at the top).
	return false;
}

export function crossSiteRefusal(event: RequestEvent): Response {
	const message = `Cross-site ${event.request.method} form submissions are forbidden`;
	if (event.request.headers.get('accept') === 'application/json') {
		return new Response(JSON.stringify({ message }), {
			status: 403,
			headers: { 'content-type': 'application/json' }
		});
	}
	return new Response(message, { status: 403 });
}
