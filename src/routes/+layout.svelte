<script lang="ts">
	import './layout.css';
	import { page } from '$app/state';
	import { afterNavigate, onNavigate } from '$app/navigation';
	import { setCart } from '$lib/cart/cart.svelte';
	import SiteHeader from '$lib/components/SiteHeader.svelte';
	import SiteFooter from '$lib/components/SiteFooter.svelte';
	import NavLoader from '$lib/components/NavLoader.svelte';
	import ConnectionNotice from '$lib/components/ConnectionNotice.svelte';
	import ConsentBanner from '$lib/components/ConsentBanner.svelte';
	import { startTracking, trackPageView } from '$lib/tracking/meta-pixel';
	import { BRAND_THEME_COLOR } from '$lib/brand';

	let { children, data } = $props();

	// Per-request cart state, shared by context. Never a module singleton —
	// on the server that would be shared across concurrent requests.
	//
	// Passed as a FUNCTION so the badge is correct in server-rendered HTML and
	// still tracks `data` across navigations. Seeding a copy would go stale;
	// syncing in an $effect would leave the badge empty until hydration, and
	// empty forever without JavaScript.
	setCart(() => data.cartLines ?? []);

	/**
	 * The homepage renders SiteHeader itself, because it needs a different
	 * configuration: in-page anchors, a drop CTA, and `fixed` so the hero runs
	 * full bleed beneath it. Same component, different props.
	 */
	let isHome = $derived(page.route.id === '/');
	let isAdmin = $derived(page.route.id?.startsWith('/admin') ?? false);
	/** The product experience opens on a full-bleed hero, so the header floats over it. */
	let isExperience = $derived(
		page.route.id === '/drops/[drop]' || page.route.id === '/drops/[drop]/[product]'
	);

	/** Routes that sit on cream rather than forest-black. */
	const LIGHT_ROUTES = [
		'/policies',
		'/contact',
		'/know-your-roots',
		'/account',
		'/cart',
		'/checkout',
		'/drops',
		'/impact',
		'/order',
		'/track'
	];
	/** The colours shown when the page is pulled past its top or bottom edge. */
	let edgeTop = $derived(isExperience ? '#0b0f0b' : '#ffffff');
	let edgeBottom = $derived(isAdmin ? '#ffffff' : 'var(--color-forest)');
	$effect(() => {
		const root = document.documentElement.style;
		root.setProperty('--edge-top', edgeTop);
		root.setProperty('--edge-bottom', edgeBottom);
		// The overscroll area takes the root's background colour, so match it to
		// whichever end of the page is nearer.
		let lowerHalf: boolean | null = null;
		const update = () => {
			const doc = document.documentElement;
			const next = window.scrollY + window.innerHeight / 2 > doc.scrollHeight / 2;
			if (next === lowerHalf) return;
			lowerHalf = next;
			root.setProperty('--edge-now', next ? edgeBottom : edgeTop);
		};
		update();
		window.addEventListener('scroll', update, { passive: true });
		window.addEventListener('resize', update);
		return () => {
			window.removeEventListener('scroll', update);
			window.removeEventListener('resize', update);
		};
	});

	/**
	 * The checkout reads as one sheet: Cart → Checkout → Payment → Order slide
	 * up going forward and down going back, with the header still.
	 */
	const FLOW = ['/cart', '/checkout/information', '/checkout/processing', '/order/[token]'];
	onNavigate((navigation) => {
		const from = FLOW.indexOf(navigation.from?.route.id ?? '');
		const to = FLOW.indexOf(navigation.to?.route.id ?? '');
		if (from < 0 || to < 0 || from === to) return;
		if (!document.startViewTransition) return;
		if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;

		document.documentElement.dataset.stepDir = to > from ? 'forward' : 'back';
		return new Promise((resolve) => {
			const transition = document.startViewTransition(async () => {
				resolve();
				await navigation.complete;
			});
			transition.finished.finally(() => {
				delete document.documentElement.dataset.stepDir;
			});
		});
	});

	/*
	 * The Meta pixel's PageView, sent here rather than by the pixel's own
	 * history listener so a page whose URL is a key is reported under a
	 * neutral path. A no-op without consent, and outside the storefront.
	 */
	afterNavigate(() => {
		startTracking();
		trackPageView();
	});

	let surface = $derived(
		LIGHT_ROUTES.some((r) => page.route.id?.startsWith(r)) ? 'light' : 'dark'
	) as 'light' | 'dark';
</script>

<svelte:head>
	<!-- The Rootwear tree, in the browser's own theme: dark ink on light tabs,
	     cream on dark ones. PNGs first for browsers without SVG icons (Safari);
	     the SVG last, so browsers that can use it prefer it. -->
	<link rel="icon" href="/favicon-dark.png" sizes="32x32" media="(prefers-color-scheme: light)" />
	<link rel="icon" href="/favicon-light.png" sizes="32x32" media="(prefers-color-scheme: dark)" />
	<link rel="icon" href="/favicon.svg" type="image/svg+xml" />
	<link rel="apple-touch-icon" href="/apple-touch-icon.png" />
	<meta name="theme-color" content={isAdmin ? '#ffffff' : BRAND_THEME_COLOR} />
</svelte:head>

{#if isHome}
	<!-- The homepage renders its own SiteHeader (anchored hero, drop CTA, fixed). -->
	{@render children()}
{:else if isAdmin}
	<!-- Operations is a separate workspace without the storefront chrome. Its
	     own layout (src/routes/admin/+layout.svelte) sets the theme. -->
	{@render children()}
{:else}
	<!--
		The ground AND the ink.

		:root carries color-scheme: dark, so the UA default text colour is white.
		The dark pages relied on that and never set a colour of their own — which
		meant painting this wrapper white left white ink on a white ground and
		the drop title disappeared. A wrapper that sets a background must set the
		ink that goes with it.

		The ground the header's glass sits on.

		The shell is translucent by design, so it shows whatever is behind it —
		and behind a sticky header is this wrapper, not the page content below
		it. Without an explicit background here it showed `body`, which is
		forest-black, and a light route's header came out muddy olive. Painting
		the wrapper to match the route keeps the glass reading as glass.
	-->
	<div
		class="min-h-svh {surface === 'light'
			? 'bg-paper text-forest'
			: 'bg-forest-black text-stone-100'}"
	>
		<!-- The experience opens on a dark hero: start the header dark, so it
		     does not flash light before it measures what is behind it. -->
		<SiteHeader
			surface={isExperience ? 'dark' : surface}
			position={isExperience ? 'fixed' : 'sticky'}
		/>
		{@render children()}
	</div>

	<SiteFooter policies={data.footerPolicies ?? []} />
{/if}

<!-- Between pages, on every route: a top bar and a breathing veil. -->
<NavLoader />
{#if !isAdmin}<ConnectionNotice />{/if}
{#if !isAdmin}<ConsentBanner />{/if}

<!-- One footer for every route, the landing lockup included. -->
{#if isHome}
	<SiteFooter policies={data.footerPolicies ?? []} />
{/if}
