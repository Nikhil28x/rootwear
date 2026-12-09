<script lang="ts">
	/**
	 * §06 — "Notify-me sits on every sold-out piece and size."
	 *
	 * Deliberately ONE FORM PER SIZE, each inside a native <details>. A single
	 * form with a size picker would need JavaScript to know which size was
	 * selected before submitting; this works with the browser alone, and it is
	 * also the literal reading of §06 — the notify-me sits on the size.
	 *
	 * Writes app.notify_requests, which is unique on (variant_id, email), so a
	 * second submission of the same address returns 'already' and is reported
	 * as "you are already on this list" rather than as a failure.
	 */
	import { enhance } from '$lib/forms/enhance';
	import Button from '$lib/components/ui/Button.svelte';
	import Accordion from '$lib/components/ui/Accordion.svelte';
	import DemandField from './DemandField.svelte';
	import ConsentCheck from './ConsentCheck.svelte';
	import { resultFor } from './demand-result';
	import { untrack } from 'svelte';
	import { trackLead } from '$lib/tracking/meta-pixel';

	let {
		dropSlug,
		variantId,
		size,
		productName = '',
		form = null,
		action = '?/notify',
		source = 'drop_page',
		surface = 'dark',
		open = false
	}: {
		dropSlug: string;
		variantId: string;
		size: string;
		productName?: string;
		form?: unknown;
		action?: string;
		source?: string;
		surface?: 'dark' | 'light';
		open?: boolean;
	} = $props();

	/** Every notify-me on the page sees the same `form`; only one owns it. */
	let mine = $derived(resultFor(form, 'notify', variantId));
	let problem = $derived(mine && !mine.ok ? mine : null);
	let done = $derived(mine && mine.ok ? mine : null);
	// Meta pixel: keyed on the signup's id, so a data reload doesn't re-send.
	let leadId = $derived(done?.trackingId ?? null);
	$effect(() => {
		if (leadId) untrack(() => trackLead(done));
	});

	let title = $derived(
		productName ? `Notify me — ${productName}, ${size}` : `Notify me when ${size} returns`
	);
	let muted = $derived(surface === 'light' ? 'text-forest/70' : 'text-stone-400');
</script>

<Accordion {title} {surface} open={open || Boolean(mine)}>
	{#if done}
		<p class="text-[15px] leading-relaxed {muted}" role="status">
			{done.status === 'already'
				? `You're already on the list for ${size}. We'll email ${done.email} when it's back.`
				: `Done — we'll email ${done.email} when ${size} is back.`}
		</p>
	{:else}
		<form
			method="POST"
			{action}
			use:enhance
			class="flex flex-col gap-5"
			aria-label="Notify me when size {size} returns"
		>
			<input type="hidden" name="dropSlug" value={dropSlug} />
			<input type="hidden" name="variantId" value={variantId} />
			<input type="hidden" name="source" value={source} />

			<DemandField
				id="notify-email-{variantId}"
				name="email"
				label="Email"
				type="email"
				required
				{surface}
				autocomplete="email"
				inputmode="email"
				placeholder="you@example.com"
				value={problem?.email ?? ''}
				error={problem?.field === 'email' ? problem.message : ''}
			/>

			<ConsentCheck
				id="notify-consent-{variantId}"
				{surface}
				error={problem?.field === 'consent' ? problem.message : ''}
				label="Email me when this size is back in stock."
			/>

			{#if problem?.field === 'form'}
				<p class="border-l-2 border-gold pl-3 text-[13px] {muted}" role="alert">
					{problem.message}
				</p>
			{/if}

			<Button type="submit" variant="outline" {surface}>Notify me</Button>
		</form>
	{/if}
</Accordion>
