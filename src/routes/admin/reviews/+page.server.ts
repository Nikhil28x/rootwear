import { fail } from '@sveltejs/kit';
import type { Actions, PageServerLoad } from './$types';
import { requirePermission, requireSection } from '$lib/server/admin/roles';
import { actorLabel, staffActor } from '$lib/server/admin/session';
import {
	listReviews,
	moderateReview,
	ReviewError,
	reviewCounts,
	type ReviewStatus
} from '$lib/server/reviews';

/**
 * Buyer reviews (0039). Every one is from a signed-in customer about a
 * delivered order; nothing reaches the product page until it is approved
 * here. The default view is the queue.
 */
const VIEWS = ['pending', 'approved', 'rejected', 'all'] as const;

export const load: PageServerLoad = async (event) => {
	const actor = await staffActor(event);
	requireSection(actor, 'reviews');
	const raw = event.url.searchParams.get('view') ?? 'pending';
	const view = (VIEWS as readonly string[]).includes(raw)
		? (raw as ReviewStatus | 'all')
		: 'pending';
	const [reviews, counts] = await Promise.all([listReviews(view), reviewCounts()]);
	return { view, reviews, counts };
};

async function moderate(event: Parameters<Actions[string]>[0], status: 'approved' | 'rejected') {
	const actor = await staffActor(event);
	requirePermission(actor, 'reviews.moderate');
	const id = String((await event.request.formData()).get('id') ?? '');
	try {
		await moderateReview({ id, status, actor: actorLabel(actor) });
	} catch (err) {
		if (err instanceof ReviewError) return fail(400, { error: err.message });
		throw err;
	}
	return {
		message: status === 'approved' ? 'Approved. It is on the product page now.' : 'Rejected.'
	};
}

export const actions: Actions = {
	approve: (event) => moderate(event, 'approved'),
	reject: (event) => moderate(event, 'rejected')
};
