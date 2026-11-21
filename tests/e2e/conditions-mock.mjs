// Shopper journeys under awkward real-world conditions, against the IN-MEMORY
// store with mock payments (same setup as checkout-mock.mjs):
//
//   npx vite dev --mode mock --port 5299
//   PLAYWRIGHT_CORE=… CHROME_PATH=… BASE=http://localhost:5299 node tests/e2e/conditions-mock.mjs
//
// In-app browsers (Instagram, Facebook, WhatsApp) with their Origin quirks,
// JavaScript off, slow 3G with repeated taps, the network dropping mid-order,
// cookies blocked, a hostile site posting to the cart, back/refresh after
// paying, tiny and landscape screens.
import { createRequire } from 'node:module';
import http from 'node:http';

const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_CORE ?? 'playwright-core');
const BASE = process.env.BASE ?? 'http://localhost:5299';
const PRODUCT = '/drops/01-pineapple-haze/tee';

let pass = 0;
const failures = [];
function check(name, ok, detail = '') {
	if (ok) pass++;
	else failures.push(`${name}${detail ? ` — ${detail}` : ''}`);
	console.log(`  ${ok ? 'PASS' : 'FAIL'}  ${name}${!ok && detail ? `  (${detail})` : ''}`);
}

const b = await chromium.launch(
	process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {}
);

const UA = {
	instagramIos:
		'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/22B83 Instagram 356.0.0.21.107 (iPhone15,3; iOS 18_1; en_IN; en; scale=3.00; 1290x2796; 653279712)',
	facebookAndroid:
		'Mozilla/5.0 (Linux; Android 14; SM-S918B Build/UP1A.231005.007; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/129.0.6668.100 Mobile Safari/537.36 [FB_IAB/FB4A;FBAV/484.0.0.42.109;]',
	whatsappAndroid:
		'Mozilla/5.0 (Linux; Android 13; Pixel 7 Build/TQ3A.230901.001; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/129.0.6668.100 Mobile Safari/537.36'
};
const PHONE = { width: 390, height: 844 };

/**
 * A shopper. `posts` rewrites every POST's headers the way a given in-app
 * browser does; `noCookies` drops every Set-Cookie, as a browser with
 * cookies blocked would.
 */
async function shopper({ viewport = PHONE, userAgent, js = true, posts, noCookies = false } = {}) {
	const ctx = await b.newContext({
		viewport,
		userAgent,
		javaScriptEnabled: js,
		isMobile: viewport.width < 900,
		hasTouch: viewport.width < 900
	});
	const page = await ctx.newPage();
	page.errors = [];
	page.on('pageerror', (e) => page.errors.push(String(e)));
	if (noCookies) {
		await ctx.addInitScript(() =>
			Object.defineProperty(Navigator.prototype, 'cookieEnabled', { get: () => false })
		);
	}
	if (posts || noCookies) {
		await page.route('**/*', async (route) => {
			const req = route.request();
			// Cookies blocked: whatever the server set is gone before the next request.
			if (noCookies) {
				await ctx.clearCookies();
				const headers = { ...req.headers() };
				delete headers.cookie;
				return route.continue({ headers });
			}
			if (req.method() !== 'POST') return route.continue();
			const res = await route.fetch({ headers: posts({ ...req.headers() }), maxRedirects: 0 });
			return route.fulfill({ response: res });
		});
	}
	return { ctx, page };
}

const alerts = async (page) =>
	(await page.locator('[role=alert]').allInnerTexts()).join(' | ').replace(/\s+/g, ' ');

/** Picks the first size still on sale; returns its label, or ''. */
async function pickSize(page) {
	const labels = page.locator('label[for^="buy-"]');
	if (!(await labels.first().isVisible())) {
		await page.locator('button.buybar__cta').click();
		await labels.first().waitFor({ state: 'visible', timeout: 8000 });
	}
	const n = await labels.count();
	for (let i = 0; i < n; i++) {
		const l = labels.nth(i);
		const id = await l.getAttribute('for');
		const aria = (await page.locator(`#${id}`).getAttribute('aria-label')) ?? '';
		if (!/sold out/i.test(aria)) {
			await l.click();
			return (await l.innerText()).trim();
		}
	}
	return '';
}

async function buyNow(page) {
	await page.goto(BASE + PRODUCT, { waitUntil: 'networkidle' });
	const size = await pickSize(page);
	await Promise.all([
		page.waitForURL(/\/(checkout|cart)/, { timeout: 20000 }).catch(() => {}),
		page.locator('button.buybar__cta').click()
	]);
	return size;
}

async function fillAddress(page, who) {
	if (!page.url().includes('/checkout/information'))
		await page.goto(BASE + '/checkout/information', { waitUntil: 'networkidle' });
	await page.fill('input[name=email]', `${who}@example.com`);
	await page.fill('input[name=name]', `${who} Test`);
	await page.fill('input[name=phone]', '9876543210');
	await page.fill('input[name=line1]', '12 Test Street');
	await page.fill('input[name=city]', 'Bengaluru');
	const st = page.locator('[name=state]');
	if ((await st.evaluate((el) => el.tagName)) === 'SELECT')
		await st.selectOption({ label: 'Karnataka' });
	else await st.fill('Karnataka');
	await page.fill('input[name=pincode]', '560001');
}

async function placeOrder(page) {
	await Promise.all([
		page.waitForURL(/checkout\/processing/, { timeout: 20000 }).catch(() => {}),
		page.locator('form button[type=submit]').last().click()
	]);
	return new URL(page.url()).searchParams.get('order');
}

async function pay(page) {
	await page.getByRole('button', { name: 'Simulate payment' }).click();
	await page.waitForURL(/\/order\//, { timeout: 25000 }).catch(() => {});
}

async function cartQuantities(page) {
	await page.goto(BASE + '/cart', { waitUntil: 'networkidle' });
	return page.locator('input[name=quantity]').evaluateAll((els) => els.map((e) => e.value));
}

/** One whole purchase in a given browser; returns what happened. */
async function fullPurchase(name, opts) {
	const { ctx, page } = await shopper(opts);
	const size = await buyNow(page);
	check(`${name}: Buy now reaches checkout (size ${size})`, page.url().includes('/checkout/information'), `${page.url()} ${await alerts(page)}`);
	await fillAddress(page, name.replace(/\W/g, ''));
	const order = await placeOrder(page);
	check(`${name}: order placed`, Boolean(order), `${page.url()} ${await alerts(page)}`);
	await pay(page);
	check(`${name}: payment confirmed, on order page`, /\/order\//.test(page.url()), page.url());
	check(`${name}: no script errors`, page.errors.length === 0, page.errors.join(' | '));
	await ctx.close();
}

// ---------------------------------------------------------------------------
console.log('\n1. In-app browsers, all the way to a paid order');
await fullPurchase('Instagram iOS (no Origin, no Referer, no Sec-Fetch)', {
	userAgent: UA.instagramIos,
	posts: (h) => {
		delete h.origin;
		delete h.referer;
		delete h['sec-fetch-site'];
		return h;
	}
});
await fullPurchase('Facebook Android (Origin: null)', {
	userAgent: UA.facebookAndroid,
	posts: (h) => ({ ...h, origin: 'null' })
});
await fullPurchase('WhatsApp Android WebView', { userAgent: UA.whatsappAndroid });

// ---------------------------------------------------------------------------
console.log('\n2. JavaScript switched off');
{
	const { ctx, page } = await shopper({ viewport: { width: 1280, height: 900 }, js: false });
	await page.goto(BASE + PRODUCT);
	// Without JS the fixed bar is a plain form: pick the radio, submit.
	const size = await page.locator('input[id^="buy-"]').evaluateAll((els) => {
		const el = els.find((e) => !e.disabled && !/sold out/i.test(e.getAttribute('aria-label') ?? ''));
		el.checked = true;
		return el.getAttribute('aria-label');
	});
	await Promise.all([
		page.waitForURL(/\/(checkout|cart)/, { timeout: 15000 }).catch(() => {}),
		page.locator('button.buybar__cta').evaluate((b) => b.click())
	]);
	check(`no-JS: Buy now (size ${size}) reaches checkout`, page.url().includes('/checkout/information'), page.url());
	await fillAddress(page, 'nojs');
	const order = await placeOrder(page);
	check('no-JS: order placed', Boolean(order), page.url());
	await page.getByRole('button', { name: 'Simulate payment' }).click();
	await page.waitForLoadState('load');
	// Without JS there is no poll: "Check again" is the poll.
	for (let i = 0; i < 5 && !/\/order\//.test(page.url()); i++) {
		const again = page.getByRole('link', { name: 'Check again' });
		if (await again.count()) await again.click();
		else await page.reload();
		await page.waitForLoadState('load');
	}
	check('no-JS: payment confirmed, on order page', /\/order\//.test(page.url()), page.url());
	await ctx.close();
}

// ---------------------------------------------------------------------------
console.log('\n3. Slow 3G phone, Buy now tapped three times');
{
	const { ctx, page } = await shopper({ userAgent: UA.whatsappAndroid });
	await page.goto(BASE + PRODUCT, { waitUntil: 'networkidle' });
	const size = await pickSize(page);
	const cdp = await ctx.newCDPSession(page);
	await cdp.send('Network.emulateNetworkConditions', {
		offline: false,
		latency: 400,
		downloadThroughput: (400 * 1024) / 8,
		uploadThroughput: (400 * 1024) / 8
	});
	const cta = page.locator('button.buybar__cta');
	await cta.click();
	await cta.click({ force: true, timeout: 2000 }).catch(() => {});
	await cta.click({ force: true, timeout: 2000 }).catch(() => {});
	await page.waitForURL(/\/checkout\/information/, { timeout: 30000 }).catch(() => {});
	check(`slow 3G: lands on checkout (size ${size})`, page.url().includes('/checkout/information'), page.url());
	await cdp.send('Network.emulateNetworkConditions', {
		offline: false,
		latency: 0,
		downloadThroughput: -1,
		uploadThroughput: -1
	});
	const qty = await cartQuantities(page);
	check('slow 3G: three taps are still ONE piece', qty.join(',') === '1', qty.join(','));
	await ctx.close();
}

// ---------------------------------------------------------------------------
console.log('\n4. Network drops just as Place order is tapped');
{
	const { ctx, page } = await shopper();
	await buyNow(page);
	await fillAddress(page, 'offline');
	await ctx.setOffline(true);
	await page.locator('form button[type=submit]').last().click();
	await page.waitForTimeout(1500);
	const said = await alerts(page);
	check('offline: still on checkout, nothing lost', page.url().includes('/checkout/information'), page.url());
	check(
		'offline: typed address kept',
		(await page.inputValue('input[name=line1]')) === '12 Test Street'
	);
	check('offline: shopper told something went wrong', said.length > 0, '(no message shown)');
	await ctx.setOffline(false);
	const order = await placeOrder(page);
	check('back online: retry places the order', Boolean(order), `${page.url()} ${await alerts(page)}`);
	await pay(page);
	check('back online: paid', /\/order\//.test(page.url()), page.url());
	await ctx.close();
}

// ---------------------------------------------------------------------------
console.log('\n5. Cookies blocked');
{
	const { ctx, page } = await shopper({ noCookies: true });
	await buyNow(page);
	await page.waitForTimeout(500);
	let said = await alerts(page);
	check('no cookies: Buy now explains instead of going on', /cookie/i.test(said), said || page.url());
	await page.goto(BASE + '/cart', { waitUntil: 'networkidle' });
	said = await alerts(page);
	const body = (await page.locator('main').innerText()).replace(/\s+/g, ' ');
	check(
		'no cookies: the empty cart says why',
		page.errors.length === 0 && /cookie/i.test(said + body),
		`${page.url()} | ${said || body.slice(0, 160)}`
	);
	await ctx.close();
}

// ---------------------------------------------------------------------------
console.log('\n6. A hostile site posts to the cart');
{
	// The victim has a cart.
	const victim = await shopper({ viewport: { width: 1280, height: 900 } });
	await buyNow(victim.page);
	const before = await cartQuantities(victim.page);
	const variantId = await victim.page.evaluate(async () => '');

	// Another origin (127.0.0.1 is a different site from localhost).
	const attack = (policy, how) => `<!doctype html><meta name=referrer content="${policy}">
<form id=f method=POST action="${BASE}/cart?/updateQuantity" enctype="${how}">
<input name=variantId value="x"><input name=quantity value=0></form>
<form id=g method=POST action="${BASE}/checkout/information" enctype="${how}">
<input name=email value=evil@example.com></form>
<script>document.getElementById(location.hash==='#g'?'g':'f').submit()</script>`;
	const server = http.createServer((req, res) => {
		const [policy, how] = req.url.includes('noref')
			? ['no-referrer', 'application/x-www-form-urlencoded']
			: req.url.includes('text')
				? ['unsafe-url', 'text/plain']
				: ['unsafe-url', 'multipart/form-data'];
		res.writeHead(200, { 'content-type': 'text/html' });
		res.end(attack(policy, how));
	});
	await new Promise((r) => server.listen(5398, '127.0.0.1', r));

	for (const path of ['/a', '/noref', '/text', '/a#g', '/noref#g']) {
		const res = victim.page.waitForResponse((r) => r.request().method() === 'POST', {
			timeout: 8000
		});
		await victim.page.goto(`http://127.0.0.1:5398${path}`).catch(() => {});
		const r = await res.catch(() => null);
		check(`attack ${path}: refused`, r?.status() === 403, String(r?.status()));
	}

	// A no-cors fetch from the hostile page, the other way to fire a post.
	await victim.page.goto('http://127.0.0.1:5398/a').catch(() => {});
	const fetched = await victim.page.evaluate(async (base) => {
		try {
			await fetch(base + '/cart?/remove', {
				method: 'POST',
				mode: 'no-cors',
				credentials: 'include',
				body: new URLSearchParams({ variantId: 'x' })
			});
			return 'sent';
		} catch (e) {
			return String(e);
		}
	}, BASE);
	const after = await cartQuantities(victim.page);
	check('after every attack the victim cart is untouched', after.join(',') === before.join(','), `${before} → ${after} (${fetched})`);
	void variantId;
	server.close();
	await victim.ctx.close();
}

// ---------------------------------------------------------------------------
console.log('\n7. Back button and refresh after paying');
{
	const { ctx, page } = await shopper();
	await buyNow(page);
	await fillAddress(page, 'back');
	const order = await placeOrder(page);
	await pay(page);
	const orderUrl = page.url();
	check('paid', /\/order\//.test(orderUrl), orderUrl);
	await page.reload({ waitUntil: 'networkidle' });
	check('refresh on the order page keeps it', page.url() === orderUrl, page.url());
	await page.goBack({ waitUntil: 'networkidle' }).catch(() => {});
	const back = page.url();
	const payButton = await page.getByRole('button', { name: 'Simulate payment' }).count();
	check('back from the order page offers no second payment', payButton === 0, back);
	await page.goto(BASE + '/checkout/processing?order=' + order, { waitUntil: 'networkidle' });
	check(
		'reopening the pay link of a paid order goes to the order',
		/\/order\//.test(page.url()),
		page.url()
	);
	const qty = await cartQuantities(page);
	check('the cart is empty after paying', qty.length === 0, qty.join(','));
	await ctx.close();
}

// ---------------------------------------------------------------------------
console.log('\n8. Tiny and landscape screens');
for (const [label, viewport] of [
	['320px phone', { width: 320, height: 640 }],
	['landscape phone', { width: 844, height: 390 }]
]) {
	const { ctx, page } = await shopper({ viewport, userAgent: UA.instagramIos });
	for (const path of [PRODUCT]) {
		await page.goto(BASE + path, { waitUntil: 'networkidle' });
	}
	const size = await buyNow(page);
	check(`${label}: Buy now works (size ${size})`, page.url().includes('/checkout/information'), page.url());
	for (const path of [PRODUCT, '/cart', '/checkout/information']) {
		await page.goto(BASE + path, { waitUntil: 'networkidle' });
		const over = await page.evaluate(
			() => document.documentElement.scrollWidth - document.documentElement.clientWidth
		);
		check(`${label}: ${path} has no sideways scroll`, over <= 1, `${over}px`);
	}
	const visible = await page.locator('button[type=submit]').last().isVisible();
	check(`${label}: checkout button reachable`, visible);
	await ctx.close();
}

await b.close();
console.log(`\n${pass} passed, ${failures.length} failed`);
if (failures.length) {
	console.log(failures.map((f) => `  - ${f}`).join('\n'));
	process.exit(1);
}
