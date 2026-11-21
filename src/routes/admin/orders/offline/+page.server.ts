import { fail, redirect } from '@sveltejs/kit';
import type { Actions, PageServerLoad } from './$types';
import { requirePermission } from '$lib/server/admin/roles';
import { actorLabel, staffActor } from '$lib/server/admin/session';
import { getCatalogueClient } from '$lib/server/db/clients';
import {
	OFFLINE_PAYMENT_METHODS,
	OrderError,
	recordOfflineSale,
	type OfflinePaymentMethod
} from '$lib/server/orders/admin';
import { parseIstInput } from '$lib/components/admin/tone';

/**
 * Record a sale made in person. It becomes a delivered order marked
 * "offline": stock comes off the same count the website sells from, the
 * founder's price applies exactly as it does online, and it shows in the
 * reports. Nobody is emailed.
 */

type ProductRow = {
	id: string;
	name: string;
	launch_price_paise: number;
	offer_price_paise: number | null;
	offer_pieces: number | null;
	offer_label: string | null;
	offer_taken: number | null;
	drops: { name: string; number: number; state: string } | null;
	variants: {
		id: string;
		size: string;
		sku: string;
		stock_count: number;
		reserved_count: number;
		colourways: { name: string } | null;
	}[];
};

const SIZE_ORDER = ['XS', 'S', 'M', 'L', 'XL', 'XXL'];

export const load: PageServerLoad = async (event) => {
	const actor = await staffActor(event);
	requirePermission(actor, 'orders.edit');

	const { data, error } = await getCatalogueClient()
		.from('products')
		.select(
			'id, name, launch_price_paise, offer_price_paise, offer_pieces, offer_label, offer_taken, ' +
				'drops ( name, number, state ), ' +
				'variants ( id, size, sku, stock_count, reserved_count, colourways ( name ) )'
		)
		.order('name');
	if (error) throw new Error(`products read failed: ${error.message}`);

	const products = ((data ?? []) as unknown as ProductRow[])
		.filter((p) => p.drops && p.drops.state !== 'ARCHIVED' && p.variants.length)
		.map((p) => ({
			id: p.id,
			name: p.name,
			drop: p.drops ? `Drop ${String(p.drops.number).padStart(2, '0')}` : '',
			launchPrice: Number(p.launch_price_paise),
			offer:
				p.offer_price_paise !== null && p.offer_pieces !== null
					? {
							price: Number(p.offer_price_paise),
							label: p.offer_label || 'Founder’s price',
							left: Math.max(0, p.offer_pieces - Number(p.offer_taken ?? 0))
						}
					: null,
			variants: [...p.variants]
				.sort(
					(a, b) =>
						(a.colourways?.name ?? '').localeCompare(b.colourways?.name ?? '') ||
						SIZE_ORDER.indexOf(a.size) - SIZE_ORDER.indexOf(b.size)
				)
				.map((v) => ({
					id: v.id,
					label: [v.colourways?.name, v.size].filter(Boolean).join(' / '),
					sku: v.sku,
					available: Math.max(0, v.stock_count - v.reserved_count)
				}))
		}));

	return {
		products,
		methods: OFFLINE_PAYMENT_METHODS.map((m) => ({ value: m.value, label: m.label })),
		idempotencyKey: crypto.randomUUID()
	};
};

export const actions: Actions = {
	default: async (event) => {
		const actor = await staffActor(event);
		requirePermission(actor, 'orders.edit');
		const form = await event.request.formData();
		const text = (key: string) => String(form.get(key) ?? '').trim();

		const rupees = Number(text('collected').replace(/[₹,\s]/g, ''));
		const soldAtRaw = text('sold_at');
		const soldAt = soldAtRaw ? parseIstInput(soldAtRaw) : Date.now();
		const values = Object.fromEntries(
			[...form.entries()].map(([k, v]) => [k, typeof v === 'string' ? v : ''])
		);

		if (!text('variant')) return fail(400, { error: 'Pick the size that was sold.', values });
		if (!Number.isFinite(rupees) || rupees < 0)
			return fail(400, { error: 'Enter the amount collected, in rupees.', values });
		if (soldAt === null)
			return fail(400, { error: 'Enter the date and time of the sale.', values });

		let order: { id: string; number: string };
		try {
			order = await recordOfflineSale({
				idempotencyKey: text('key') || crypto.randomUUID(),
				variantId: text('variant'),
				quantity: Number(text('quantity') || '1'),
				collected: Math.round(rupees * 100),
				paymentMethod: text('method') as OfflinePaymentMethod,
				soldAt: new Date(soldAt),
				buyerName: text('name') || null,
				buyerPhone: text('phone') || null,
				buyerEmail: text('email') || null,
				notes: text('notes') || null,
				actor: actorLabel(actor)
			});
		} catch (err) {
			if (err instanceof OrderError) return fail(400, { error: err.message, values });
			throw err;
		}
		redirect(303, `/admin/orders/${order.id}`);
	}
};
