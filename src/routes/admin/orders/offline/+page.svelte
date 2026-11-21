<script lang="ts">
	import { enhance } from '$app/forms';
	import { Store } from '@lucide/svelte';
	import Field from '$lib/components/admin/ui/Field.svelte';
	import PageHeader from '$lib/components/admin/ui/PageHeader.svelte';
	import Section from '$lib/components/admin/ui/Section.svelte';
	import Notice from '$lib/components/admin/Notice.svelte';
	import { submitter } from '$lib/components/admin/enhance';
	import { getToaster } from '$lib/components/admin/toast.svelte';
	import { istInputValue } from '$lib/components/admin/tone';
	import { formatInr, paise } from '$lib/money';

	let { data, form } = $props();
	const toaster = getToaster();

	const values = $derived((form?.values ?? {}) as Record<string, string>);

	let productId = $state('');
	let variantId = $state('');
	let quantity = $state(1);
	let collected = $state('');
	let collectedTouched = $state(false);

	$effect.pre(() => {
		if (!productId) {
			const fromForm = data.products.find((p) => p.variants.some((v) => v.id === values.variant));
			productId = fromForm?.id ?? data.products[0]?.id ?? '';
			variantId = values.variant ?? '';
			quantity = Number(values.quantity) || 1;
			if (values.collected) {
				collected = values.collected;
				collectedTouched = true;
			}
		}
	});

	let product = $derived(data.products.find((p) => p.id === productId) ?? null);
	let variant = $derived(product?.variants.find((v) => v.id === variantId) ?? null);

	/** Mirrors app.record_offline_sale: founder's pieces first, then launch price. */
	let pricing = $derived.by(() => {
		if (!product) return null;
		const offerQty = product.offer ? Math.min(quantity, product.offer.left) : 0;
		const launchQty = Math.max(0, quantity - offerQty);
		const total = (product.offer?.price ?? 0) * offerQty + product.launchPrice * launchQty;
		return { offerQty, launchQty, total };
	});

	// Prefill the amount with the price until someone types their own.
	$effect(() => {
		if (pricing && !collectedTouched) collected = String(pricing.total / 100);
	});

	let collectedPaise = $derived(Math.round(Number(collected.replace(/[₹,\s]/g, '')) * 100));
	let discount = $derived(
		pricing && Number.isFinite(collectedPaise) ? pricing.total - collectedPaise : 0
	);

	const now = istInputValue(Date.now());
</script>

<svelte:head><title>Record offline sale · Rootwear admin</title></svelte:head>

<div class="flex max-w-[760px] flex-col gap-6">
	<PageHeader
		title="Record offline sale"
		description="A tee sold in person. It comes off the same stock the website sells from, counts toward the founder’s pieces and shows in reports. Nobody is emailed."
		back={{ href: '/admin/orders?view=offline', label: 'Offline sales' }}
	/>

	{#if form?.error}<Notice kind="error">{form.error}</Notice>{/if}

	{#if data.products.length === 0}
		<Notice kind="info">There is nothing on sale to record a sale against.</Notice>
	{:else}
		<form method="POST" class="flex flex-col gap-6" use:enhance={submitter(toaster)}>
			<input type="hidden" name="key" value={data.idempotencyKey} />

			<Section title="What was sold">
				<div class="grid gap-4 sm:grid-cols-2">
					<Field label="Piece" id="os-product">
						{#snippet children({ describedBy })}
							<select
								id="os-product"
								class="q-select"
								aria-describedby={describedBy}
								bind:value={productId}
								onchange={() => (variantId = '')}
							>
								{#each data.products as p (p.id)}
									<option value={p.id}>{p.drop} · {p.name}</option>
								{/each}
							</select>
						{/snippet}
					</Field>

					<Field label="Size" id="os-variant">
						{#snippet children({ describedBy })}
							<select
								id="os-variant"
								name="variant"
								class="q-select"
								required
								aria-describedby={describedBy}
								bind:value={variantId}
							>
								<option value="" disabled>Pick a size</option>
								{#each product?.variants ?? [] as v (v.id)}
									<option value={v.id} disabled={v.available === 0}
										>{v.label} — {v.available === 0 ? 'none left' : `${v.available} left`}</option
									>
								{/each}
							</select>
						{/snippet}
					</Field>

					<Field label="Pieces" id="os-quantity">
						{#snippet children({ describedBy })}
							<input
								id="os-quantity"
								name="quantity"
								type="number"
								min="1"
								max={variant?.available ?? 25}
								class="q-input"
								required
								aria-describedby={describedBy}
								bind:value={quantity}
							/>
						{/snippet}
					</Field>

					<Field label="Sold on" id="os-sold-at" help="India time. Defaults to now.">
						{#snippet children({ describedBy })}
							<input
								id="os-sold-at"
								name="sold_at"
								type="datetime-local"
								class="q-input"
								max={now}
								value={values.sold_at ?? now}
								aria-describedby={describedBy}
							/>
						{/snippet}
					</Field>
				</div>
			</Section>

			<Section title="Payment">
				{#if pricing && product}
					<p class="text-[14px] text-q-secondary">
						Price:
						<strong class="text-q-text">{formatInr(paise(pricing.total))}</strong>
						{#if pricing.offerQty > 0}
							· {pricing.offerQty} at {product.offer?.label} ({formatInr(
								paise(product.offer?.price ?? 0)
							)}){#if pricing.launchQty > 0}, {pricing.launchQty} at launch price{/if}
						{:else if product.offer}
							· launch price (no {product.offer.label.toLowerCase()} pieces left)
						{/if}
					</p>
				{/if}
				<div class="grid gap-4 sm:grid-cols-2">
					<Field
						label="Amount collected (₹)"
						id="os-collected"
						help={discount > 0
							? `${formatInr(paise(discount))} below the price — recorded as a discount.`
							: discount < 0
								? 'More than the price. Check the amount.'
								: 'What the buyer actually paid.'}
					>
						{#snippet children({ describedBy })}
							<input
								id="os-collected"
								name="collected"
								inputmode="decimal"
								class="q-input"
								required
								aria-describedby={describedBy}
								bind:value={collected}
								oninput={() => (collectedTouched = true)}
							/>
						{/snippet}
					</Field>

					<Field label="Paid by" id="os-method">
						{#snippet children({ describedBy })}
							<select
								id="os-method"
								name="method"
								class="q-select"
								required
								aria-describedby={describedBy}
							>
								{#each data.methods as m (m.value)}
									<option value={m.value} selected={(values.method ?? 'upi') === m.value}
										>{m.label}</option
									>
								{/each}
							</select>
						{/snippet}
					</Field>
				</div>
			</Section>

			<Section title="Buyer">
				<p class="text-[13px] text-q-secondary">
					All optional. With an email, the sale joins that customer’s history and they can review it
					once signed in.
				</p>
				<div class="grid gap-4 sm:grid-cols-2">
					<Field label="Name" id="os-name" optional>
						{#snippet children({ describedBy })}
							<input
								id="os-name"
								name="name"
								class="q-input"
								autocomplete="off"
								value={values.name ?? ''}
								aria-describedby={describedBy}
							/>
						{/snippet}
					</Field>
					<Field label="Phone" id="os-phone" optional>
						{#snippet children({ describedBy })}
							<input
								id="os-phone"
								name="phone"
								type="tel"
								class="q-input"
								autocomplete="off"
								value={values.phone ?? ''}
								aria-describedby={describedBy}
							/>
						{/snippet}
					</Field>
					<Field label="Email" id="os-email" optional>
						{#snippet children({ describedBy })}
							<input
								id="os-email"
								name="email"
								type="email"
								class="q-input"
								autocomplete="off"
								value={values.email ?? ''}
								aria-describedby={describedBy}
							/>
						{/snippet}
					</Field>
					<Field label="Note" id="os-notes" optional help="Where it sold, e.g. a pop-up.">
						{#snippet children({ describedBy })}
							<input
								id="os-notes"
								name="notes"
								class="q-input"
								value={values.notes ?? ''}
								aria-describedby={describedBy}
							/>
						{/snippet}
					</Field>
				</div>
			</Section>

			<div>
				<button type="submit" class="q-btn q-btn-primary" disabled={!variantId}
					><Store /> Record sale</button
				>
			</div>
		</form>
	{/if}
</div>
