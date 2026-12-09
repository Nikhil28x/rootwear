/**
 * The Meta (Facebook) pixel: Meta's base code, plus the storefront's events.
 *
 * Three rules the stock snippet doesn't follow, and why:
 *
 * 1. Nothing loads until the visitor allows advertising cookies (consent.svelte.ts).
 *    The privacy policy promises exactly that.
 *
 * 2. Only the storefront is measured. /admin is staff and would pollute the
 *    ad data; /account, /auth and /api are the customer's own business.
 *
 * 3. Meta is never shown a URL that is a key. /order/<token>,
 *    /checkout/processing?order=<token>, /checkout/balance/<reservation> and
 *    /cart/recover/<token> each open someone's order, address and phone
 *    number to whoever holds the link — and the pixel reports the page URL
 *    with every event. On those pages the event is sent while the address
 *    bar briefly shows a neutral path, then put straight back. For the same
 *    reason the pixel's own history tracking is off (it would report the
 *    raw URL on every client-side navigation); the layout sends PageView.
 *
 * Automatic events and automatic advanced matching ("autoConfig") are off as
 * well: they read buttons and form fields, including the checkout's email and
 * phone, which the privacy policy doesn't cover.
 */
import { browser, dev } from '$app/environment';
import { consent } from './consent.svelte';

export const META_PIXEL_ID = '1036090409507811';

type Fbq = {
	(...args: unknown[]): void;
	callMethod?: (...args: unknown[]) => void;
	queue: unknown[];
	push: unknown;
	loaded: boolean;
	version: string;
	disablePushState?: boolean;
	allowDuplicatePageViews?: boolean;
};

declare global {
	interface Window {
		fbq?: Fbq;
		_fbq?: Fbq;
	}
}

const EXCLUDED = ['/admin', '/account', '/auth', '/api'];

/** Pages whose URL opens someone's order: the path Meta is shown instead. */
const PRIVATE: ReadonlyArray<[prefix: string, shown: string]> = [
	['/order/', '/order/confirmed'],
	['/checkout/processing', '/checkout/processing'],
	['/checkout/balance/', '/checkout/balance'],
	['/cart/recover/', '/cart/recover']
];

/** Whether this page is part of the measured storefront. */
export function isTracked(pathname: string): boolean {
	return !EXCLUDED.some((prefix) => pathname === prefix || pathname.startsWith(prefix + '/'));
}

/** The URL Meta may see for this location: itself, or a neutral stand-in with no key. */
export function shownUrl(location: Pick<Location, 'origin' | 'pathname' | 'href'>): string {
	const match = PRIVATE.find(([prefix]) => location.pathname.startsWith(prefix));
	return match ? location.origin + match[1] : location.href;
}

/** Off on the dev server, so local work never lands in the ad account. */
function enabled(): boolean {
	if (!browser) return false;
	if (!dev) return true;
	try {
		return localStorage.getItem('rw-pixel-dev') === '1';
	} catch {
		return false;
	}
}

let ready: Promise<void> | null = null;

/** Meta's base code, done as code rather than an inline <script>. Idempotent. */
function install(): Promise<void> {
	if (ready) return ready;

	if (!window.fbq) {
		const n = function (this: unknown) {
			// eslint-disable-next-line prefer-rest-params
			if (n.callMethod) n.callMethod.apply(n, arguments as unknown as unknown[]);
			// eslint-disable-next-line prefer-rest-params
			else n.queue.push(arguments);
		} as unknown as Fbq;
		window.fbq = n;
		if (!window._fbq) window._fbq = n;
		n.push = n;
		n.loaded = true;
		n.version = '2.0';
		n.queue = [];
	}
	const fbq = window.fbq;
	fbq.disablePushState = true;
	// A client-side navigation is a real page view, even back to the same URL.
	fbq.allowDuplicatePageViews = true;
	fbq('consent', 'grant');
	fbq('set', 'autoConfig', false, META_PIXEL_ID);
	fbq('init', META_PIXEL_ID);

	ready = new Promise<void>((resolve) => {
		const script = document.createElement('script');
		script.async = true;
		script.src = 'https://connect.facebook.net/en_US/fbevents.js';
		// Blocked (an ad blocker, a dead network): calls stay queued, harmlessly.
		script.onload = script.onerror = () => resolve();
		document.head.appendChild(script);
	});
	return ready;
}

/** Withdrawal: tell the pixel to stop, and remove the cookies it set. */
export function stopTracking() {
	if (!browser) return;
	window.fbq?.('consent', 'revoke');
	const host = location.hostname;
	const domains = ['', host, '.' + host, '.' + host.split('.').slice(-2).join('.')];
	for (const name of ['_fbp', '_fbc']) {
		for (const domain of domains) {
			document.cookie = `${name}=; Max-Age=0; path=/` + (domain ? `; domain=${domain}` : '');
		}
	}
}

/**
 * Whether an event sent now would go anywhere. Reads `consent.value`, so an
 * $effect that checks it runs again when the visitor answers the banner.
 */
export function active(): boolean {
	return enabled() && consent.value === 'granted' && isTracked(location.pathname);
}

/**
 * Send one call to the pixel, if the visitor allowed it and this page is
 * measured. The URL is fixed now, at the moment of the action, and shown to
 * Meta when the call goes out (after the script loads).
 */
function send(args: unknown[]) {
	if (!active()) return;
	const intended = shownUrl(location);
	const isPrivate = intended !== location.href;
	void install()
		.then(() => (isPrivate ? warm() : true))
		.then((ok) => {
			const fbq = window.fbq;
			if (!fbq || !ok) return;
			const real = location.href;
			if (real === intended) {
				fbq(...args);
				return;
			}
			// SvelteKit keeps its own entries in history.state: put back the same object.
			const state = history.state;
			history.replaceState(state, '', intended);
			try {
				fbq(...args);
			} finally {
				history.replaceState(state, '', real);
			}
		});
}

/**
 * Resolves true once the pixel has its configuration from Meta. Until then
 * fbevents.js holds every event and reads the page URL only when it finally
 * sends — after the neutral URL has been put back — so an event from a
 * private page must wait for this. Fails closed: false (drop the event) if
 * the configuration never arrives.
 */
let warmed: Promise<boolean> | null = null;
function warm(): Promise<boolean> {
	warmed ??= new Promise<boolean>((resolve) => {
		const deadline = Date.now() + 10_000;
		const check = () => {
			const loaded = performance
				.getEntriesByType('resource')
				.some((entry) => entry.name.includes('/signals/config/' + META_PIXEL_ID));
			// A beat after the response, for the config script to run and register.
			if (loaded) setTimeout(() => resolve(true), 500);
			else if (Date.now() > deadline) resolve(false);
			else setTimeout(check, 100);
		};
		check();
	}).then((ok) => {
		if (!ok) warmed = null; // try again on the next event
		return ok;
	});
	return warmed;
}

/** Ensure the pixel is loaded once consent arrives, even with no event yet. */
export function startTracking() {
	if (!enabled() || consent.value !== 'granted') return;
	void install();
}

export function trackPageView() {
	send(['track', 'PageView']);
}

export type PixelEvent = 'ViewContent' | 'AddToCart' | 'InitiateCheckout' | 'Purchase' | 'Lead';

/**
 * A standard event. Sent a tick later so the page's own PageView (sent by
 * the layout after its children mount) goes first.
 */
export function track(event: PixelEvent, params: Record<string, unknown> = {}, eventId?: string) {
	setTimeout(() => {
		send(eventId ? ['track', event, params, { eventID: eventId }] : ['track', event, params]);
	}, 0);
}

/**
 * A demand signup (notify-me, drop request, pre-order) that actually added
 * someone: "already on the list" is not a new lead. The signup's own id is
 * the event id, so a reload of the answer can't count twice.
 */
export function trackLead(
	result: { ok: boolean; status?: string; intent: string; trackingId?: string } | null
) {
	if (!result?.ok || result.status !== 'recorded' || !result.trackingId) return;
	track('Lead', { content_name: result.intent }, 'lead-' + result.trackingId);
}

/** Paise to the rupee value Meta expects. */
export function rupees(paise: number): number {
	return Math.round(paise) / 100;
}
