// Shopper journeys through cart → checkout → payment, the way people actually
// behave: two buyers racing for the last pieces, closing the payment screen
// and coming back, changing the basket in another tab while paying, letting
// the payment window lapse, double-clicking Pay.
//
// Runs against the IN-MEMORY store with mock payments — no database, nothing
// real is touched:
//
//   .env.mock  (gitignored) with CATALOGUE_SOURCE=mock, PAYMENT_PROVIDER=mock,
//              blank Supabase/Razorpay keys, ORDER_PAYMENT_WINDOW_MINUTES=0.5
//   npx vite dev --mode mock --port 5299
//   PLAYWRIGHT_CORE=… CHROME_PATH=… BASE=http://localhost:5299 node tests/e2e/checkout-mock.mjs
//
// Restart the dev server between runs: the mock store is per process.
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_CORE ?? 'playwright-core');
const BASE = process.env.BASE ?? 'http://localhost:5299';
const PRODUCT = '/drops/01-pineapple-haze/tee';
const WINDOW_MS = 30_000; // ORDER_PAYMENT_WINDOW_MINUTES=0.5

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

/** A shopper is a browser profile: own cookies, own cart. */
async function shopper(viewport = { width: 1280, height: 900 }) {
	const ctx = await b.newContext({ viewport });
	const page = await ctx.newPage();
	page.errors = [];
	page.on('pageerror', (e) => page.errors.push(String(e)));
	page.on('console', (m) => {
		if (m.type() === 'error' && !/Failed to load resource/.test(m.text()))
			page.errors.push(m.text());
	});
	return { ctx, page };
}

const text = async (page) => (await page.locator('main').innerText()).replace(/\s+/g, ' ');
const alerts = async (page) =>
	(await page.locator('[role=alert]').allInnerTexts()).join(' | ').replace(/\s+/g, ' ');

async function buyNow(page, size) {
	await page.goto(BASE + PRODUCT, { waitUntil: 'networkidle' });
	const label = page
		.locator(`label[for^="buy-"]`)
		.filter({ hasText: new RegExp(`^\\s*${size}\\s*$`) })
		.first();
	// On a phone the sizes live in a panel the shopper opens first.
	if (!(await label.isVisible())) {
		await page.locator('button.buybar__cta').click();
		await label.waitFor({ state: 'visible', timeout: 5000 });
	}
	await label.click();
	await Promise.all([
		page.waitForURL(/\/(checkout|cart)/, { timeout: 15000 }).catch(() => {}),
		page.locator('button.buybar__cta').click()
	]);
}

async function setQuantity(page, n) {
	await page.goto(BASE + '/cart', { waitUntil: 'networkidle' });
	const qty = page.locator('input[name=quantity]').first();
	await qty.fill(String(n));
	await Promise.all([
		page.waitForResponse((r) => r.url().includes('updateQuantity')).catch(() => {}),
		page.getByRole('button', { name: 'Update' }).first().click()
	]);
	await page.waitForTimeout(400);
}

async function fillAddress(page, who) {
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
		page.waitForURL(/checkout\/processing/, { timeout: 15000 }).catch(() => {}),
		page.locator('form button[type=submit]').last().click()
	]);
	await page.waitForTimeout(300);
	return new URL(page.url()).searchParams.get('order');
}

async function pay(page) {
	await page.getByRole('button', { name: 'Simulate payment' }).click();
	await page.waitForURL(/\/order\//, { timeout: 20000 }).catch(() => {});
}

/** What the product page offers for a size right now, as a stranger sees it. */
async function sizeSoldOut(size) {
	const { ctx, page } = await shopper();
	await page.goto(BASE + PRODUCT, { waitUntil: 'networkidle' });
	const label = await page
		.locator('input[id^="buy-"]')
		.evaluateAll((els) => els.map((e) => e.getAttribute('aria-label')));
	await ctx.close();
	return label.some((l) => l === `${size}, sold out`);
}

// ---------------------------------------------------------------------------
console.log('\n1. Happy path: Buy now → address → pay → confirmation');
{
	const { ctx, page } = await shopper();
	await buyNow(page, 'M');
	check('Buy now lands on checkout', page.url().includes('/checkout/information'), page.url());
	await fillAddress(page, 'asha');
	const token = await placeOrder(page);
	check('order placed → payment screen', Boolean(token), page.url());
	check('payment screen asks to pay', /Complete your payment/.test(await text(page)));
	await pay(page);
	check('paid → order page', page.url().includes('/order/' + token), page.url());
	{
		await page
			.locator('h1', { hasText: 'Your order' })
			.waitFor({ timeout: 15000 })
			.catch(() => {});
		const said = await text(page);
		check(
			'order page confirms the order',
			/will be arriving|confirmation email/i.test(said),
			said.slice(0, 200)
		);
	}
	await page.goto(BASE + '/cart', { waitUntil: 'networkidle' });
	check('cart retired after payment', /empty/i.test(await text(page)));
	check('no browser errors', page.errors.length === 0, page.errors.slice(0, 2).join(' | '));
	await ctx.close();
}

// ---------------------------------------------------------------------------
console.log('\n2. Validation keeps what was typed');
{
	const { ctx, page } = await shopper();
	await buyNow(page, 'L');
	await fillAddress(page, 'ravi');
	await page.fill('input[name=pincode]', '000001');
	await page.locator('form button[type=submit]').last().click();
	await page.waitForTimeout(1200);
	check('bad pincode stays on checkout', page.url().includes('/checkout/information'));
	check('typed name kept after error', (await page.inputValue('input[name=name]')) === 'ravi Test');
	check('pincode error shown', /pincode|PIN/i.test(await text(page)));
	await ctx.close();
}

// ---------------------------------------------------------------------------
console.log('\n3. Two buyers, last pieces of XS (2 sellable)');
const A = await shopper();
const B = await shopper();
let orderA;
{
	await buyNow(A.page, 'XS');
	await setQuantity(A.page, 2);
	check('A holds 2 × XS in cart', (await A.page.inputValue('input[name=quantity]')) === '2');
	await buyNow(B.page, 'XS');
	check('B can still cart XS (carts hold nothing)', B.page.url().includes('/checkout'));

	await fillAddress(A.page, 'buyer-a');
	orderA = await placeOrder(A.page);
	check('A places the order for both pieces', Boolean(orderA), A.page.url());
	check('XS now shows sold out to strangers', await sizeSoldOut('XS'));

	await fillAddress(B.page, 'buyer-b');
	await B.page.locator('form button[type=submit]').last().click();
	await B.page.waitForTimeout(1500);
	const said = await alerts(B.page);
	check(
		'B is refused before any payment screen',
		B.page.url().includes('/checkout/information'),
		B.page.url()
	);
	check('B is told exactly which size went', /XS has sold out/.test(said), said);
	check('B is told they were not charged', /haven't been charged/.test(said), said);
	await B.page.goto(BASE + '/cart', { waitUntil: 'networkidle' });
	check(
		'B cart explains the sold-out line',
		/sold out since you added it/i.test(await text(B.page))
	);
	await B.page.getByRole('button', { name: 'Remove' }).first().click();
	await B.page.waitForTimeout(800);
	check('B can remove the dead line', /empty/i.test(await text(B.page)));
}

// ---------------------------------------------------------------------------
console.log('\n4. A closes the payment screen and comes back');
{
	await A.page.goto(BASE + '/checkout/information?payment=cancelled', { waitUntil: 'networkidle' });
	const t = await text(A.page);
	check('cart survived the abandoned payment', /XS/.test(t));
	check(
		"A's own held pieces are not shown as sold out",
		!/Only 0 left|sold out/i.test(t),
		t.slice(0, 200)
	);
	await A.page.goto(BASE + '/cart', { waitUntil: 'networkidle' });
	check('cart quantity still 2', (await A.page.inputValue('input[name=quantity]')) === '2');
	check('cart has no sold-out warning for A', !/sold out|Only 0/i.test(await text(A.page)));
	await fillAddress(A.page, 'buyer-a');
	const again = await placeOrder(A.page);
	check(
		'same basket replays the SAME order (no second hold)',
		again === orderA,
		`${again} vs ${orderA}`
	);
}

// ---------------------------------------------------------------------------
console.log('\n5. A changes the basket in another tab while paying');
let tabA2;
{
	tabA2 = await A.ctx.newPage();
	tabA2.errors = [];
	tabA2.on('pageerror', (e) => tabA2.errors.push(String(e)));
	await setQuantity(tabA2, 1);
	await fillAddress(tabA2, 'buyer-a');
	const orderA2 = await placeOrder(tabA2);
	check('changed basket is a NEW order', Boolean(orderA2) && orderA2 !== orderA, `${orderA2}`);
	check('the freed XS is back on sale', !(await sizeSoldOut('XS')));

	// Tab 1 still shows the old payment screen. Reloading it must not offer
	// to pay for the superseded order.
	await A.page.goto(BASE + '/checkout/processing?order=' + orderA, { waitUntil: 'networkidle' });
	const t = await text(A.page);
	check('old payment screen no longer takes payment', !/Simulate payment/.test(t), t.slice(0, 160));
	check('old order shows as cancelled', /cancelled/i.test(t), t.slice(0, 160));

	await tabA2.goto(BASE + '/checkout/processing?order=' + orderA2, { waitUntil: 'networkidle' });
	await pay(tabA2);
	check('new order pays normally', tabA2.url().includes('/order/' + orderA2), tabA2.url());
	check(
		'charged for 1 piece, not 2',
		/1 ×|Qty 1|× 1|1 x/i.test(await text(tabA2)) || !/2 ×/.test(await text(tabA2))
	);
}

// ---------------------------------------------------------------------------
console.log('\n6. Double-clicking Pay places one order');
{
	const { ctx, page } = await shopper();
	await buyNow(page, 'S');
	await fillAddress(page, 'double');
	// The button disables itself while submitting, so the UI path is one
	// post. A flaky network can still deliver two: send them together, with
	// this shopper's own cookies, the way a resubmitted form would arrive.
	const form = {
		email: 'double@example.com',
		name: 'double Test',
		phone: '9876543210',
		line1: '12 Test Street',
		line2: '',
		city: 'Bengaluru',
		state: 'Karnataka',
		pincode: '560001',
		notes: '',
		country: 'IN'
	};
	const post = () =>
		page.request.post(BASE + '/checkout/information', {
			form,
			headers: { origin: BASE },
			maxRedirects: 0
		});
	const [r1, r2, r3] = await Promise.all([post(), post(), post()]);
	// Without Accept: text/html SvelteKit answers an action with JSON.
	const where = await Promise.all(
		[r1, r2, r3].map(async (r) => {
			const body = await r.json().catch(() => ({}));
			return body.location ?? r.headers()['location'] ?? `status ${r.status()} ${body.type ?? ''}`;
		})
	);
	const tokens = where.map((l) => new URL(l, BASE).searchParams.get('order'));
	check('every submit lands on a payment screen', tokens.every(Boolean), where.join(' | '));
	check(
		'three submits, one order',
		new Set(tokens).size === 1,
		tokens.map((t) => t?.slice(0, 8)).join(',')
	);
	await page.goto(BASE + '/cart', { waitUntil: 'networkidle' });
	const qtys = await page
		.locator('input[name=quantity]')
		.evaluateAll((els) => els.map((e) => e.value));
	check('cart intact after the burst (1 × S)', qtys.join(',') === '1', qtys.join(','));
	await ctx.close();
}

// ---------------------------------------------------------------------------
console.log('\n7. Buy now keeps what is already in the cart');
{
	const { ctx, page } = await shopper();
	await buyNow(page, 'L');
	await buyNow(page, 'XL');
	await page.goto(BASE + '/cart', { waitUntil: 'networkidle' });
	const t = await text(page);
	check('both lines are in the cart', /Size L\b/.test(t) && /Size XL\b/.test(t), t.slice(0, 200));
	await buyNow(page, 'XL');
	await page.goto(BASE + '/cart', { waitUntil: 'networkidle' });
	const qtys = await page
		.locator('input[name=quantity]')
		.evaluateAll((els) => els.map((e) => e.value));
	check('Buy now twice is still one XL', qtys.join(',') === '1,1', qtys.join(','));
	await ctx.close();
}

// ---------------------------------------------------------------------------
console.log('\n8. Coupons');
{
	const { ctx, page } = await shopper();
	await buyNow(page, 'L');
	await page.goto(BASE + '/cart', { waitUntil: 'networkidle' });
	await page.fill('#coupon-code', 'LASTSEASON');
	await page.getByRole('button', { name: 'Apply' }).click();
	await page.waitForTimeout(800);
	check('expired code refused with a reason', /expired|no longer/i.test(await text(page)));
	await page.fill('#coupon-code', 'ROOTS10');
	await page.getByRole('button', { name: 'Apply' }).click();
	await page.waitForTimeout(800);
	const t = await text(page);
	check(
		'new code reports on itself, not the old refusal',
		!/expired/i.test(t) && /ROOTS10/.test(t),
		t.slice(0, 200)
	);
	await fillAddress(page, 'coupon');
	const token = await placeOrder(page);
	check('discounted order placed', Boolean(token));
	check('payment screen shows the discount', /Discount/.test(await text(page)));
	await ctx.close();
}

// ---------------------------------------------------------------------------
console.log('\n9. The payment window lapses');
{
	const { ctx, page } = await shopper();
	await buyNow(page, 'L');
	await setQuantity(page, 3);
	await fillAddress(page, 'slow');
	const token = await placeOrder(page);
	check('order placed', Boolean(token));
	console.log(`  …waiting ${WINDOW_MS / 1000 + 2}s for the payment window to lapse`);
	await page.waitForTimeout(WINDOW_MS + 2000);
	await page.goto(BASE + '/checkout/processing?order=' + token, { waitUntil: 'networkidle' });
	const t = await text(page);
	check('lapsed order offers no payment', !/Simulate payment/.test(t), t.slice(0, 160));
	check('lapsed order says cancelled', /cancelled/i.test(t), t.slice(0, 160));
	await page.goto(BASE + '/cart', { waitUntil: 'networkidle' });
	check('cart still there to try again', /Size L\b/.test(await text(page)));
	await ctx.close();
}

// ---------------------------------------------------------------------------
console.log('\n10. Phone layout');
{
	const { ctx, page } = await shopper({ width: 375, height: 812 });
	await buyNow(page, 'L');
	for (const path of [PRODUCT, '/cart', '/checkout/information']) {
		await page.goto(BASE + path, { waitUntil: 'networkidle' });
		const overflow = await page.evaluate(
			() => document.documentElement.scrollWidth - document.documentElement.clientWidth
		);
		check(`no sideways scroll on ${path}`, overflow <= 1, `${overflow}px`);
	}
	await ctx.close();
}

for (const p of [A.page, B.page, tabA2].filter(Boolean))
	check(
		'no browser errors (racing shoppers)',
		p.errors.length === 0,
		p.errors.slice(0, 2).join(' | ')
	);

await b.close();
console.log(`\n${pass} passed, ${failures.length} failed`);
for (const f of failures) console.log('  - ' + f);
process.exit(failures.length ? 1 : 0);
