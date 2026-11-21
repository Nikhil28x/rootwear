<script lang="ts">
	/**
	 * Shown when a form post could not reach the server (see
	 * $lib/forms/enhance.ts). Nothing on the page was lost; the shopper just
	 * presses the button again. Clears itself when the device comes back
	 * online or the next post goes through.
	 */
	import { connection } from '$lib/forms/connection.svelte';

	$effect(() => {
		const back = () => (connection.lost = false);
		window.addEventListener('online', back);
		return () => window.removeEventListener('online', back);
	});
</script>

{#if connection.lost}
	<div class="conn" role="alert">
		<p>
			We couldn't reach Rootwear — your connection may have dropped. Nothing you typed is lost;
			try again in a moment.
		</p>
		<button type="button" aria-label="Dismiss" onclick={() => (connection.lost = false)}>×</button>
	</div>
{/if}

<style>
	.conn {
		position: fixed;
		z-index: 60;
		top: calc(12px + env(safe-area-inset-top, 0px));
		left: 50%;
		transform: translateX(-50%);
		width: min(34rem, calc(100% - 32px));
		display: flex;
		align-items: flex-start;
		gap: 12px;
		padding: 12px 12px 12px 16px;
		background: var(--color-forest-black, #0b0f0b);
		color: #f3efe6;
		border: 1px solid rgb(255 255 255 / 0.12);
		box-shadow: 0 18px 50px -20px rgb(0 0 0 / 0.55);
		font-size: 14px;
		line-height: 1.45;
	}
	.conn p {
		margin: 0;
		flex: 1;
	}
	.conn button {
		flex: none;
		width: 32px;
		height: 32px;
		margin: -6px -4px -6px 0;
		font-size: 20px;
		color: inherit;
	}
</style>
