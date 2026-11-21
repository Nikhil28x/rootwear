/**
 * SvelteKit's `enhance`, minus one behaviour: when a post never reaches the
 * server (the phone lost signal mid-checkout), SvelteKit's default swaps the
 * whole page for the error page — the shopper's typed address and the page
 * they were on vanish. Here a lost connection keeps the page exactly as it
 * was and raises the site-wide "couldn't reach us" notice instead
 * (ConnectionNotice.svelte), so tapping the button again just works.
 *
 * Every other result — success, redirect, validation failure, a real server
 * error — is handled exactly as SvelteKit would.
 */
import { enhance as kitEnhance } from '$app/forms';
import type { ActionResult, SubmitFunction } from '@sveltejs/kit';
import { connection } from './connection.svelte';

/** A fetch that threw, as opposed to a server that answered with an error. */
function unreachable(result: ActionResult): boolean {
	if (result.type !== 'error') return false;
	if (typeof navigator !== 'undefined' && navigator.onLine === false) return true;
	// fetch() rejects with a TypeError on a network failure; a server error
	// arrives as a plain object with a status.
	return result.error instanceof TypeError && result.status === undefined;
}

export function enhance(form: HTMLFormElement, submit: SubmitFunction = () => {}) {
	return kitEnhance(form, async (input) => {
		const after = await submit(input);
		return async (opts) => {
			if (unreachable(opts.result)) {
				connection.lost = true;
				// The page's own handler still runs (to clear its spinner, say),
				// but its call to `update()` must not render the error page.
				if (after) await after({ ...opts, update: async () => {} });
				return;
			}
			connection.lost = false;
			if (after) await after(opts);
			else await opts.update();
		};
	});
}
