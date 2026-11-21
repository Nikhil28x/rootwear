/**
 * Reviews from verified buyers (0039).
 *
 * Only a signed-in customer can write one, only about a piece on one of their
 * own DELIVERED orders, and nothing is shown on the site until someone in
 * admin approves it. The database enforces ownership and delivery
 * (app.submit_review); this module validates the form and shapes the reads.
 *
 * With CATALOGUE_SOURCE other than supabase there is no database, so the
 * storefront simply shows no reviews and the account form stays closed.
 */
import { getCatalogueClient, getServiceClient } from '$lib/server/db/clients';
import { catalogueSource } from '$lib/server/env';
import { writeAudit } from '$lib/server/admin/audit';

export class ReviewError extends Error {}

export type ReviewStatus = 'pending' | 'approved' | 'rejected';

export const REVIEW_BODY_MIN = 10;
export const REVIEW_BODY_MAX = 1000;
export const REVIEW_NAME_MAX = 40;

/** One approved review, as the product page shows it. */
export type PublicReview = {
	readonly id: string;
	readonly rating: number;
	readonly body: string;
	readonly name: string;
	readonly at: number;
};

export type ReviewSummary = {
	readonly count: number;
	/** Mean rating, one decimal. Null with no reviews. */
	readonly average: number | null;
	readonly reviews: readonly PublicReview[];
};

const EMPTY: ReviewSummary = { count: 0, average: null, reviews: [] };

const enabled = () => catalogueSource() === 'supabase';

/** Approved reviews for a product, newest first. Never throws: the page renders without them. */
export async function approvedReviews(productId: string, limit = 12): Promise<ReviewSummary> {
	if (!enabled()) return EMPTY;
	try {
		const client = getServiceClient();
		const [list, all] = await Promise.all([
			client
				.from('reviews')
				.select('id, rating, body, display_name, created_at')
				.eq('product_id', productId)
				.eq('status', 'approved')
				.order('created_at', { ascending: false })
				.limit(limit),
			client.from('reviews').select('rating').eq('product_id', productId).eq('status', 'approved')
		]);
		if (list.error || all.error) return EMPTY;
		const ratings = ((all.data ?? []) as { rating: number }[]).map((r) => r.rating);
		return {
			count: ratings.length,
			average: ratings.length
				? Math.round((ratings.reduce((a, b) => a + b, 0) / ratings.length) * 10) / 10
				: null,
			reviews: (
				(list.data ?? []) as {
					id: string;
					rating: number;
					body: string;
					display_name: string;
					created_at: string;
				}[]
			).map((r) => ({
				id: r.id,
				rating: r.rating,
				body: r.body,
				name: r.display_name,
				at: Date.parse(r.created_at)
			}))
		};
	} catch {
		return EMPTY;
	}
}

/** A piece on a customer's order, and their review of it if they wrote one. */
export type ReviewablePiece = {
	readonly productId: string;
	readonly name: string;
	readonly review: {
		readonly rating: number;
		readonly body: string;
		readonly displayName: string;
		readonly status: ReviewStatus;
	} | null;
};

/**
 * The pieces this customer can review on this order. Empty unless the order
 * is theirs and delivered. `customerId` must come from the verified session.
 */
export async function reviewablePieces(
	customerId: string,
	orderNumber: string
): Promise<ReviewablePiece[]> {
	if (!enabled()) return [];
	const client = getServiceClient();
	const { data: order } = await client
		.from('orders')
		.select('id, state')
		.eq('order_number', orderNumber)
		.eq('customer_id', customerId)
		.maybeSingle();
	const row = order as { id: string; state: string } | null;
	if (!row || row.state !== 'delivered') return [];

	const [{ data: lines }, { data: reviews }] = await Promise.all([
		client.from('order_lines').select('variant_id, name_snapshot').eq('order_id', row.id),
		client
			.from('reviews')
			.select('product_id, rating, body, display_name, status')
			.eq('order_id', row.id)
	]);
	const lineRows = (lines ?? []) as { variant_id: string; name_snapshot: string }[];
	if (!lineRows.length) return [];

	const { data: variants } = await getCatalogueClient()
		.from('variants')
		.select('id, product_id')
		.in(
			'id',
			lineRows.map((l) => l.variant_id)
		);
	const productOf = new Map(
		((variants ?? []) as { id: string; product_id: string }[]).map((v) => [v.id, v.product_id])
	);
	const reviewOf = new Map(
		(
			(reviews ?? []) as {
				product_id: string;
				rating: number;
				body: string;
				display_name: string;
				status: ReviewStatus;
			}[]
		).map((r) => [r.product_id, r])
	);

	const pieces = new Map<string, ReviewablePiece>();
	for (const line of lineRows) {
		const productId = productOf.get(line.variant_id);
		if (!productId || pieces.has(productId)) continue;
		const review = reviewOf.get(productId);
		pieces.set(productId, {
			productId,
			name: line.name_snapshot,
			review: review
				? {
						rating: review.rating,
						body: review.body,
						displayName: review.display_name,
						status: review.status
					}
				: null
		});
	}
	return [...pieces.values()];
}

export async function submitReview(input: {
	customerId: string;
	orderNumber: string;
	productId: string;
	rating: number;
	body: string;
	displayName: string;
}): Promise<void> {
	if (!enabled()) throw new ReviewError('Reviews are not open yet.');
	const body = input.body.trim();
	const name = input.displayName.trim();
	if (!Number.isInteger(input.rating) || input.rating < 1 || input.rating > 5)
		throw new ReviewError('Pick a rating from one to five stars.');
	if (body.length < REVIEW_BODY_MIN)
		throw new ReviewError(`Write a little more — at least ${REVIEW_BODY_MIN} characters.`);
	if (body.length > REVIEW_BODY_MAX)
		throw new ReviewError(`Keep it under ${REVIEW_BODY_MAX} characters.`);
	if (!name) throw new ReviewError('Add the name to show with your review.');
	if (name.length > REVIEW_NAME_MAX)
		throw new ReviewError(`Keep the name under ${REVIEW_NAME_MAX} characters.`);

	const { error } = await getServiceClient().rpc('submit_review', {
		p_customer_id: input.customerId,
		p_order_number: input.orderNumber,
		p_product_id: input.productId,
		p_rating: input.rating,
		p_body: body,
		p_display_name: name
	});
	if (error) {
		if (error.code === 'P0001' || error.code === 'P0002') throw new ReviewError(error.message);
		throw new Error(`review submit failed: ${error.message}`);
	}
}

/* ------------------------------------------------------------------------ */
/* Admin                                                                     */
/* ------------------------------------------------------------------------ */

export type AdminReview = {
	readonly id: string;
	readonly rating: number;
	readonly body: string;
	readonly displayName: string;
	readonly status: ReviewStatus;
	readonly productName: string;
	readonly orderId: string;
	readonly orderNumber: string;
	readonly email: string;
	readonly createdAt: number;
	readonly moderatedBy: string | null;
	readonly moderatedAt: number | null;
};

export async function listReviews(status: ReviewStatus | 'all'): Promise<AdminReview[]> {
	const client = getServiceClient();
	let query = client
		.from('reviews')
		.select(
			'id, rating, body, display_name, status, product_id, order_id, customer_id, created_at, moderated_by, moderated_at'
		)
		.order('created_at', { ascending: false })
		.limit(200);
	if (status !== 'all') query = query.eq('status', status);
	const { data, error } = await query;
	if (error) throw new Error(`reviews read failed: ${error.message}`);
	const rows = (data ?? []) as {
		id: string;
		rating: number;
		body: string;
		display_name: string;
		status: ReviewStatus;
		product_id: string;
		order_id: string;
		customer_id: string;
		created_at: string;
		moderated_by: string | null;
		moderated_at: string | null;
	}[];
	if (!rows.length) return [];

	const unique = (values: string[]) => [...new Set(values)];
	const [orders, customers, products] = await Promise.all([
		client
			.from('orders')
			.select('id, order_number')
			.in('id', unique(rows.map((r) => r.order_id))),
		client
			.from('customers')
			.select('id, email')
			.in('id', unique(rows.map((r) => r.customer_id))),
		getCatalogueClient()
			.from('products')
			.select('id, name')
			.in('id', unique(rows.map((r) => r.product_id)))
	]);
	const numberOf = new Map(
		((orders.data ?? []) as { id: string; order_number: string }[]).map((o) => [
			o.id,
			o.order_number
		])
	);
	const emailOf = new Map(
		((customers.data ?? []) as { id: string; email: string }[]).map((c) => [c.id, c.email])
	);
	const nameOf = new Map(
		((products.data ?? []) as { id: string; name: string }[]).map((p) => [p.id, p.name])
	);

	return rows.map((r) => ({
		id: r.id,
		rating: r.rating,
		body: r.body,
		displayName: r.display_name,
		status: r.status,
		productName: nameOf.get(r.product_id) ?? r.product_id,
		orderId: r.order_id,
		orderNumber: numberOf.get(r.order_id) ?? '',
		email: emailOf.get(r.customer_id) ?? '',
		createdAt: Date.parse(r.created_at),
		moderatedBy: r.moderated_by,
		moderatedAt: r.moderated_at ? Date.parse(r.moderated_at) : null
	}));
}

export async function reviewCounts(): Promise<Record<ReviewStatus, number>> {
	const client = getServiceClient();
	const count = (status: ReviewStatus) =>
		client.from('reviews').select('id', { count: 'exact', head: true }).eq('status', status);
	const [pending, approved, rejected] = await Promise.all([
		count('pending'),
		count('approved'),
		count('rejected')
	]);
	return {
		pending: pending.count ?? 0,
		approved: approved.count ?? 0,
		rejected: rejected.count ?? 0
	};
}

export async function moderateReview(input: {
	id: string;
	status: 'approved' | 'rejected';
	actor: string;
}): Promise<void> {
	const { data, error } = await getServiceClient()
		.from('reviews')
		.update({
			status: input.status,
			moderated_by: input.actor,
			moderated_at: new Date().toISOString()
		})
		.eq('id', input.id)
		.select('id');
	if (error) throw new Error(`review update failed: ${error.message}`);
	if (!data?.length) throw new ReviewError('That review no longer exists.');
	await writeAudit(
		input.actor,
		input.status === 'approved' ? 'review approved' : 'review rejected',
		'review',
		input.id
	);
}
