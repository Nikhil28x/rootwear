<script lang="ts">
	import { enhance } from '$app/forms';
	import { Check, Star, X } from '@lucide/svelte';
	import Chip from '$lib/components/admin/ui/Chip.svelte';
	import EmptyState from '$lib/components/admin/ui/EmptyState.svelte';
	import PageHeader from '$lib/components/admin/ui/PageHeader.svelte';
	import Tabs from '$lib/components/admin/ui/Tabs.svelte';
	import { submitter } from '$lib/components/admin/enhance';
	import { getToaster } from '$lib/components/admin/toast.svelte';
	import { shortDateTime, timeAgo } from '$lib/components/admin/tone';

	let { data } = $props();
	const toaster = getToaster();

	const tabs = $derived([
		{
			href: '/admin/reviews',
			label: 'To approve',
			count: data.counts.pending || null,
			exact: true
		},
		{ href: '/admin/reviews?view=approved', label: 'Live', count: data.counts.approved || null },
		{ href: '/admin/reviews?view=rejected', label: 'Rejected' },
		{ href: '/admin/reviews?view=all', label: 'All' }
	]);

	const STATUS = {
		pending: { label: 'Waiting', tone: 'warning' },
		approved: { label: 'Live', tone: 'success' },
		rejected: { label: 'Rejected', tone: 'neutral' }
	} as const;

	const stars = (n: number) => '★'.repeat(n) + '☆'.repeat(5 - n);
</script>

<svelte:head><title>Reviews · Rootwear admin</title></svelte:head>

<div class="flex flex-col gap-6">
	<PageHeader
		title="Reviews"
		description="From verified buyers only: a signed-in customer, about a delivered order. Nothing shows on the product page until it is approved."
	/>

	<Tabs label="Review views" {tabs} />

	{#if data.reviews.length === 0}
		<div class="q-card">
			<EmptyState
				icon={Star}
				title={data.view === 'pending' ? 'Nothing waiting' : 'No reviews here'}
				body="Customers can review a piece from their account once their order is delivered."
				compact
			/>
		</div>
	{:else}
		<ul class="flex flex-col gap-3">
			{#each data.reviews as review (review.id)}
				{@const status = STATUS[review.status]}
				<li class="q-card flex flex-col gap-3 p-4">
					<div class="flex flex-wrap items-center justify-between gap-2">
						<p class="flex items-center gap-3 text-[14px]">
							<span class="tracking-[0.1em] text-q-text" aria-label="{review.rating} out of 5"
								>{stars(review.rating)}</span
							>
							<span class="font-medium text-q-text">{review.displayName}</span>
							<span class="text-q-secondary">on {review.productName}</span>
						</p>
						<Chip label={status.label} tone={status.tone} />
					</div>
					<p class="max-w-[72ch] text-[14px] leading-[22px] whitespace-pre-line text-q-body">
						{review.body}
					</p>
					<div class="flex flex-wrap items-center justify-between gap-3">
						<p class="text-[13px] text-q-secondary">
							<a class="q-link q-mono" href="/admin/orders/{review.orderId}">{review.orderNumber}</a
							>
							· {review.email} ·
							<span title={shortDateTime(review.createdAt)}>{timeAgo(review.createdAt)}</span>
							{#if review.moderatedBy && review.moderatedAt}
								· {review.status === 'approved' ? 'approved' : 'rejected'} by {review.moderatedBy}
							{/if}
						</p>
						<div class="flex gap-2">
							{#if review.status !== 'approved'}
								<form method="POST" action="?/approve" use:enhance={submitter(toaster)}>
									<input type="hidden" name="id" value={review.id} />
									<button type="submit" class="q-btn q-btn-primary q-btn-sm"
										><Check /> Approve</button
									>
								</form>
							{/if}
							{#if review.status !== 'rejected'}
								<form method="POST" action="?/reject" use:enhance={submitter(toaster)}>
									<input type="hidden" name="id" value={review.id} />
									<button type="submit" class="q-btn q-btn-ghost q-btn-sm"
										><X /> {review.status === 'approved' ? 'Take down' : 'Reject'}</button
									>
								</form>
							{/if}
						</div>
					</div>
				</li>
			{/each}
		</ul>
	{/if}
</div>
