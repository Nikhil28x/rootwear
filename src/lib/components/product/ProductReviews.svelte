<script lang="ts">
	/**
	 * What people who own the tee say about it (0039). Every review here comes
	 * from a signed-in customer whose order was delivered, and was approved in
	 * admin before it appeared. Hidden entirely until there is one to show.
	 */
	import type { ReviewSummary } from '$lib/server/reviews';

	let { summary }: { summary: ReviewSummary } = $props();

	const INITIAL = 4;
	let expanded = $state(false);
	let shown = $derived(expanded ? summary.reviews : summary.reviews.slice(0, INITIAL));

	const month = new Intl.DateTimeFormat('en-IN', {
		month: 'long',
		year: 'numeric',
		timeZone: 'Asia/Kolkata'
	});

	const stars = (n: number) => '★'.repeat(n) + '☆'.repeat(5 - n);
</script>

{#if summary.count > 0}
	<section class="reviews" aria-labelledby="reviews-title">
		<div class="reviews__head">
			<h2 id="reviews-title" class="reviews__title">From people wearing it</h2>
			{#if summary.average !== null}
				<p class="reviews__score">
					<span class="reviews__stars" aria-hidden="true">{stars(Math.round(summary.average))}</span
					>
					<span>
						{summary.average.toFixed(1)} out of 5 · {summary.count}
						{summary.count === 1 ? 'review' : 'reviews'}
					</span>
				</p>
			{/if}
		</div>

		<ul class="reviews__list">
			{#each shown as review (review.id)}
				<li class="review">
					<p class="review__stars" aria-label="{review.rating} out of 5 stars">
						{stars(review.rating)}
					</p>
					<blockquote class="review__body">{review.body}</blockquote>
					<p class="review__by">
						<span class="review__name">{review.name}</span>
						<span class="review__verified">Verified buyer</span>
						<span>{month.format(review.at)}</span>
					</p>
				</li>
			{/each}
		</ul>

		{#if summary.reviews.length > INITIAL}
			<button type="button" class="reviews__more" onclick={() => (expanded = !expanded)}>
				{expanded ? 'Show fewer' : `Show all ${summary.reviews.length}`}
			</button>
		{/if}
	</section>
{/if}

<style>
	.reviews {
		display: flex;
		flex-direction: column;
		gap: clamp(32px, 5vw, 56px);
		padding: clamp(96px, 12vw, 160px) var(--gutter, 20px) clamp(72px, 9vw, 120px);
		color: #141414;
	}
	.reviews__head {
		display: flex;
		flex-wrap: wrap;
		justify-content: space-between;
		align-items: baseline;
		gap: 12px 24px;
	}
	.reviews__title {
		font-family: var(--font-display);
		font-weight: 400;
		font-size: clamp(2.2rem, 4.4vw, 4rem);
		line-height: 1;
		letter-spacing: -0.03em;
		margin: 0;
	}
	.reviews__score {
		display: flex;
		align-items: baseline;
		gap: 12px;
		font-size: 15px;
		color: rgb(20 20 20 / 0.75);
	}
	.reviews__stars,
	.review__stars {
		color: var(--color-gold, #b8925a);
		letter-spacing: 0.12em;
	}
	.reviews__list {
		display: grid;
		grid-template-columns: repeat(auto-fill, minmax(min(100%, 320px), 1fr));
		gap: 0 clamp(32px, 5vw, 72px);
		margin: 0;
		padding: 0;
		list-style: none;
	}
	.review {
		display: flex;
		flex-direction: column;
		gap: 14px;
		padding: 28px 0;
		border-top: 1px solid rgb(31 56 42 / 0.15);
	}
	.review__stars {
		margin: 0;
		font-size: 15px;
	}
	.review__body {
		margin: 0;
		font-family: var(--font-display);
		font-size: clamp(1.15rem, 1.6vw, 1.4rem);
		line-height: 1.35;
		letter-spacing: -0.01em;
		white-space: pre-line;
		overflow-wrap: anywhere;
	}
	.review__by {
		display: flex;
		flex-wrap: wrap;
		gap: 6px 14px;
		margin: 0;
		font-size: 13px;
		color: rgb(20 20 20 / 0.7);
	}
	.review__name {
		color: #141414;
		font-weight: 500;
	}
	.review__verified::before {
		content: '✓ ';
	}
	.reviews__more {
		align-self: flex-start;
		padding: 12px 0;
		font-size: 14px;
		text-decoration: underline;
		text-underline-offset: 4px;
		color: #141414;
		background: none;
		border: 0;
		cursor: pointer;
	}
</style>
