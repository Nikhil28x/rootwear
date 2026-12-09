/**
 * The visitor's answer to "may we use advertising cookies?".
 *
 * The privacy policy promises that analytics and advertising cookies stay off
 * until the visitor opts in, and that they can withdraw as easily as they
 * agreed. So nothing in $lib/tracking runs until `consent.value` is
 * 'granted', and the footer can reopen the question at any time.
 *
 * Kept in localStorage, not a cookie: the server never needs it, and it must
 * not ride along on every request. A browser that blocks storage simply asks
 * again on the next visit, which is the safe direction to fail in.
 */
import { browser } from '$app/environment';

export type ConsentValue = 'granted' | 'denied';

const KEY = 'rw-consent';

function read(): ConsentValue | null {
	if (!browser) return null;
	try {
		const value = localStorage.getItem(KEY);
		return value === 'granted' || value === 'denied' ? value : null;
	} catch {
		return null;
	}
}

class Consent {
	/** null until the visitor answers (or while server-rendering). */
	value = $state<ConsentValue | null>(read());
	/** The footer's "Cookie settings" reopens the banner without forgetting the answer. */
	asking = $state(false);

	set(value: ConsentValue) {
		this.value = value;
		this.asking = false;
		try {
			localStorage.setItem(KEY, value);
		} catch {
			// Storage blocked: the answer holds for this visit only.
		}
	}
}

export const consent = new Consent();
