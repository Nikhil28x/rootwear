<script lang="ts">
	/**
	 * Review one piece from a delivered order (0039). Stars and a few words.
	 * Nothing goes on the site until the team approves it; an edit goes back
	 * for approval too.
	 */
	import { enhance } from '$lib/forms/enhance';
	import type { ReviewablePiece } from '$lib/server/reviews';

	type Result =
		| { product: string; sent: boolean }
		| {
				product: string;
				error: string;
				values: { rating: string; body: string; name: string };
		  }
		| undefined;

	let {
		piece,
		defaultName,
		result
	}: { piece: ReviewablePiece; defaultName: string; result: Result } = $props();

	let mine = $derived(result?.product === piece.productId ? result : undefined);
	let failed = $derived(mine && 'error' in mine ? mine : undefined);
	let sent = $derived(Boolean(mine && 'sent' in mine));

	let editing = $state(false);
	let busy = $state(false);

	// What the form starts from: a rejected submit, then the saved review, then blanks.
	let start = $derived({
		rating: Number(failed?.values.rating || piece.review?.rating || 0),
		body: failed?.values.body ?? piece.review?.body ?? '',
		name: failed?.values.name ?? piece.review?.displayName ?? defaultName
	});
	let rating = $state(0);
	$effect.pre(() => {
		rating = start.rating;
	});

	let open = $derived(!piece.review || editing || Boolean(failed));

	const STATUS_COPY = {
		pending: 'Thanks — your review is with the team and will appear on the site once approved.',
		approved: 'Your review is live on the site.',
		rejected: 'This review wasn’t published. You can edit it and send it again.'
	} as const;

	const id = $derived(`rv-${piece.productId}`);
</script>

<div class="border border-forest/20 px-6 py-7 sm:px-8">
	<p class="text-[15px] text-forest">{piece.name}</p>

	{#if piece.review && !open}
		<p
			class="mt-3 text-[15px] tracking-[0.12em] text-forest"
			aria-label="{piece.review.rating} out of 5 stars"
		>
			{'★'.repeat(piece.review.rating)}{'☆'.repeat(5 - piece.review.rating)}
		</p>
		<p class="mt-3 max-w-[62ch] text-[15px] leading-[1.8] whitespace-pre-line text-forest/80">
			{piece.review.body}
		</p>
		<p class="mt-3 text-[13px] text-forest/70">— {piece.review.displayName}</p>
		<p class="mt-5 text-[13px] text-forest/75" role="status">
			{sent ? STATUS_COPY.pending : STATUS_COPY[piece.review.status]}
		</p>
		<button
			type="button"
			class="mt-4 text-[13px] text-forest underline underline-offset-4 hover:text-forest/70"
			onclick={() => (editing = true)}>Edit review</button
		>
	{:else}
		<form
			method="POST"
			action="?/review"
			class="mt-5 flex flex-col gap-5"
			use:enhance={() => {
				busy = true;
				return async ({ update, result: res }) => {
					await update({ reset: false });
					busy = false;
					if (res.type === 'success') editing = false;
				};
			}}
		>
			<input type="hidden" name="product" value={piece.productId} />

			<fieldset>
				<legend class="text-[11px] font-medium tracking-[0.2em] text-forest/70 uppercase">
					Your rating
				</legend>
				<div class="mt-3 flex gap-1" role="radiogroup">
					{#each [1, 2, 3, 4, 5] as n (n)}
						<label class="cursor-pointer text-[1.8rem] leading-none text-forest">
							<input
								type="radio"
								name="rating"
								value={n}
								class="sr-only"
								required
								checked={rating === n}
								onchange={() => (rating = n)}
							/>
							<span aria-hidden="true">{n <= rating ? '★' : '☆'}</span>
							<span class="sr-only">{n} {n === 1 ? 'star' : 'stars'}</span>
						</label>
					{/each}
				</div>
			</fieldset>

			<label class="flex flex-col gap-2" for="{id}-body">
				<span class="text-[11px] font-medium tracking-[0.2em] text-forest/70 uppercase"
					>How’s it wearing?</span
				>
				<textarea
					id="{id}-body"
					name="body"
					rows="4"
					minlength="10"
					maxlength="1000"
					required
					class="border border-forest/25 bg-transparent px-4 py-3 text-[15px] leading-[1.7] text-forest focus:border-forest focus:outline-none"
					placeholder="Fit, feel after a few washes, where you wear it…">{start.body}</textarea
				>
			</label>

			<label class="flex max-w-[22rem] flex-col gap-2" for="{id}-name">
				<span class="text-[11px] font-medium tracking-[0.2em] text-forest/70 uppercase"
					>Name shown with it</span
				>
				<input
					id="{id}-name"
					name="name"
					maxlength="40"
					required
					value={start.name}
					class="border border-forest/25 bg-transparent px-4 py-3 text-[15px] text-forest focus:border-forest focus:outline-none"
				/>
			</label>

			{#if failed}<p class="text-[13px] text-[#9b2c2c]" role="alert">{failed.error}</p>{/if}

			<div class="flex flex-wrap items-center gap-5">
				<button
					type="submit"
					disabled={busy}
					class="bg-forest px-6 py-3 text-[11px] font-medium tracking-[0.2em] text-paper uppercase disabled:opacity-60"
					>{busy ? 'Sending…' : piece.review ? 'Send changes' : 'Send review'}</button
				>
				{#if piece.review}
					<button
						type="button"
						class="text-[13px] text-forest/75 underline underline-offset-4"
						onclick={() => (editing = false)}>Cancel</button
					>
				{/if}
				<p class="text-[13px] text-forest/65">Shown on the site once the team approves it.</p>
			</div>
		</form>
	{/if}
</div>
