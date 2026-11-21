<script lang="ts">
	/**
	 * §03 template 06 — Cart.
	 *
	 * "Guest cart, coupon field, cart-reservation window during the drop rush,
	 *  shipping estimate."
	 *
	 * Nothing on this page is computed in the browser. The prices were resolved
	 * server-side a moment ago (app.cart_lines carries no price), the discount
	 * came back from app.apply_coupon(). The cart holds no stock: it is
	 * checked and taken when the order is placed, just before payment.
	 */
	import { page } from '$app/state';
	import '$lib/components/checkout/checkout.css';
	import CheckoutSteps from '$lib/components/checkout/CheckoutSteps.svelte';
	import CartLine from '$lib/components/cart/CartLine.svelte';
	import CartSummary from '$lib/components/cart/CartSummary.svelte';
	import CouponField from '$lib/components/cart/CouponField.svelte';
	import { RETURNS_WORDING } from '$lib/content/returns';
	import { COOKIES_BLOCKED_MESSAGE, cookiesBlocked } from '$lib/checkout/cookies';
	import type { ActionData, PageData } from './$types';

	let { data, form }: { data: PageData; form: ActionData } = $props();
	/** Arrived from a cart reminder (/cart/recover/...). */
	let restored = $derived(page.url.searchParams.get('restored'));

	let cart = $derived(data.cart);
	let empty = $derived(cart.lines.length === 0);

	let problem = $derived(form && 'problem' in form ? form.problem : '');
	let couponStatus = $derived(form && 'coupon' in form ? form.coupon : null);

	/** Checked after hydration: the server cannot know, and must not guess. */
	let noCookies = $state(false);
	$effect(() => {
		noCookies = cookiesBlocked();
	});
</script>

<svelte:head>
	<title>Cart — Rootwear</title>
	<meta name="robots" content="noindex" />
</svelte:head>

<main class="co">
	{#if empty}
		<header class="co-mast">
			<div class="co-mast__text">
				<h1 class="co-title">Cart</h1>
			</div>
			<CheckoutSteps current="cart" />
		</header>
		<div class="co-single">
			{#if problem}
				<p role="alert" class="co-alert">{problem}</p>
			{/if}
			<p class="co-lede">Your cart is empty.</p>
			{#if noCookies}
				<p role="alert" class="co-alert">{COOKIES_BLOCKED_MESSAGE}</p>
			{/if}
			<div class="co-actions">
				<a class="cta" href="/drops">See the drops</a>
				<a class="link" href="/know-your-roots">Know your roots</a>
			</div>
		</div>
	{:else}
		<div class="co-grid co-grid--after">
			<header class="co-mast">
				<div class="co-mast__text">
					<h1 class="co-title">Cart</h1>
				</div>
				<CheckoutSteps current="cart" />
			</header>
			<div class="co-main">
				{#if problem || restored}
					<div class="cart-notices">
						{#if restored}
							<p role="status" class="co-note">
								{restored === 'partial'
									? 'Welcome back. Some of what you chose has sold since, so your cart holds what is still available.'
									: 'Welcome back. Your pieces are in your cart.'}
							</p>
						{/if}
						{#if problem}
							<!-- Announced, not merely coloured. -->
							<p role="alert" class="co-alert">{problem}</p>
						{/if}
					</div>
				{/if}

				<div>
					<div class="co-head">
						<h2>Pieces</h2>
					</div>

					<ul class="co-lines">
						{#each cart.lines as line (line.variantId)}
							<CartLine {line} launchInstant={line.dropLaunchInstant} />
						{/each}
					</ul>
				</div>
			</div>

			<aside class="co-aside co-card" aria-label="Order summary">
				<CartSummary totals={cart.totals} shipping={cart.shipping}>
					<a class="cta cta--full" href="/checkout/information">Checkout</a>
					<a class="link link--soft" href="/drops">Keep looking</a>
				</CartSummary>

				<CouponField
					appliedCode={cart.couponCode}
					discount={cart.totals.discount}
					problem={cart.couponProblem}
					status={couponStatus}
				/>

				{#if cart.hasPreOrderLine}
					<p class="co-note">
						<b>Includes a pre-order</b>
						Pre-order pieces ship after the drop opens.
					</p>
				{/if}

				<!-- §11: the SAME returns wording as the product page, the
				     confirmation email and the returns policy. Imported from one
				     module, never retyped. -->
				<section class="cart-returns" aria-labelledby="returns-heading">
					<h2 id="returns-heading" class="co-label">Returns</h2>
					<p class="co-fine">{RETURNS_WORDING}</p>
				</section>
			</aside>
		</div>
	{/if}
</main>

<style>
	.cart-notices {
		display: flex;
		flex-direction: column;
		gap: 12px;
	}
	.cart-returns {
		display: flex;
		flex-direction: column;
		gap: 6px;
		padding-top: 18px;
		border-top: 1px solid var(--rule);
	}
	.cart-returns h2 {
		margin: 0;
		font-weight: 400;
		color: var(--ink);
	}
</style>
