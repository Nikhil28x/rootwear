import { error, fail, redirect } from '@sveltejs/kit';
import type { Actions, PageServerLoad } from './$types';
import { account } from '$lib/server/account';
import { resolveAccountAuth } from '$lib/server/account/session';
import { ReviewError, reviewablePieces, submitReview } from '$lib/server/reviews';

/**
 * RW-143 — One order, in full.
 *
 * The URL carries the human-facing order number, which is printed on the
 * invoice and is therefore guessable. It NEVER authorises the read on its own:
 * the repository is asked for "this number, belonging to this customer", and a
 * number that exists for somebody else comes back null and 404s here — the
 * same response as a number that does not exist at all, so the page cannot be
 * used to discover which order numbers are real.
 *
 * Once delivered, each piece on the order can be reviewed (0039). The review
 * is checked against this same customer and order in the database.
 */
export const load: PageServerLoad = async (event) => {
	const auth = await resolveAccountAuth(event);
	if (auth.status !== 'signed_in') redirect(303, '/account/login');

	const customerId = auth.customer?.id ?? null;
	const order = customerId ? await account.findOrder(customerId, event.params.order) : null;

	if (!order || !customerId) {
		error(404, "We couldn't find that order.");
	}

	const reviewable =
		order.state === 'delivered' && !auth.fixtures
			? await reviewablePieces(customerId, order.orderNumber).catch(() => [])
			: [];

	return { order, reviewable };
};

export const actions: Actions = {
	review: async (event) => {
		const auth = await resolveAccountAuth(event);
		if (auth.status !== 'signed_in' || !auth.customer) redirect(303, '/account/login');

		const form = await event.request.formData();
		const productId = String(form.get('product') ?? '');
		const values = {
			product: productId,
			rating: String(form.get('rating') ?? ''),
			body: String(form.get('body') ?? ''),
			name: String(form.get('name') ?? '')
		};
		try {
			await submitReview({
				customerId: auth.customer.id,
				orderNumber: event.params.order,
				productId,
				rating: Number(values.rating),
				body: values.body,
				displayName: values.name
			});
		} catch (err) {
			if (err instanceof ReviewError)
				return fail(400, { review: { product: productId, error: err.message, values } });
			throw err;
		}
		return { review: { product: productId, sent: true } };
	}
};
