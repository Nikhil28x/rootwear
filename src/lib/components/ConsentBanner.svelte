<script lang="ts">
	/**
	 * Asks once whether Rootwear may use advertising cookies (the Meta pixel),
	 * and again whenever the footer's "Cookie settings" is pressed. Declining
	 * is one tap, the same as agreeing — the DPDP Act asks that withdrawing be
	 * as easy as giving.
	 */
	import { consent } from '$lib/tracking/consent.svelte';
	import { startTracking, stopTracking, trackPageView } from '$lib/tracking/meta-pixel';

	let open = $derived(consent.value === null || consent.asking);

	function allow() {
		const first = consent.value !== 'granted';
		consent.set('granted');
		startTracking();
		// The page they are on counts: it was shown before they answered.
		if (first) trackPageView();
	}

	function decline() {
		const had = consent.value === 'granted';
		consent.set('denied');
		if (had) stopTracking();
	}
</script>

{#if open}
	<section class="consent" aria-labelledby="consent-title">
		<p id="consent-title" class="consent__title">Cookies</p>
		<p class="consent__text">
			We use only the cookies the site needs. With your permission we'd also use Meta's advertising
			cookies, to see which of our ads bring people here. You can change this any time from the
			footer. <a href="/policies/privacy">Privacy policy</a>
		</p>
		<div class="consent__actions">
			<button type="button" class="consent__btn" onclick={decline}>No thanks</button>
			<button type="button" class="consent__btn consent__btn--yes" onclick={allow}>Allow</button>
		</div>
	</section>
{/if}

<style>
	.consent {
		position: fixed;
		/* Above the product page's buy bar, below the connection notice. */
		z-index: 55;
		left: 16px;
		bottom: calc(16px + env(safe-area-inset-bottom, 0px));
		width: min(26rem, calc(100% - 32px));
		padding: 16px;
		background: var(--color-forest-black, #0b0f0b);
		color: #f3efe6;
		border: 1px solid rgb(255 255 255 / 0.12);
		box-shadow: 0 18px 50px -20px rgb(0 0 0 / 0.55);
		font-size: 14px;
		line-height: 1.45;
	}
	.consent__title {
		margin: 0 0 6px;
		font-size: 12px;
		letter-spacing: 0.12em;
		text-transform: uppercase;
		color: rgb(243 239 230 / 0.7);
	}
	.consent__text {
		margin: 0;
	}
	.consent__text a {
		text-decoration: underline;
		text-underline-offset: 2px;
	}
	.consent__actions {
		display: flex;
		gap: 8px;
		margin-top: 14px;
	}
	.consent__btn {
		flex: 1;
		min-height: 44px;
		padding: 0 14px;
		border: 1px solid rgb(243 239 230 / 0.35);
		color: inherit;
		font-size: 14px;
	}
	.consent__btn--yes {
		background: #f3efe6;
		color: var(--color-forest-black, #0b0f0b);
		border-color: #f3efe6;
	}
</style>
