/**
 * What a shopper can actually add, size by size.
 *
 * ONE answer for every surface: the product page and the cart both call
 * this, so a size can never show "2 left" on the page and be refused by the
 * cart.
 */
import { sellableStock, type Product, type Variant } from '$lib/domain/drop';
import type { SizeOffer } from '$lib/components/drop/types';
import { cartRepository } from './index';
import { cartKeyPrefix } from './keys';

/**
 * Units of one variant open to this cart: stock, less committed orders.
 *
 * A cart holds nothing. Stock is checked and taken when the order is placed,
 * just before payment (app.commit_order locks the variant, verifies stock and
 * decrements it), and an unpaid order gives it back when its payment window
 * lapses. Other people's carts never make a size look sold out, and given a
 * cart token, neither does that cart's own unpaid order.
 */
export async function availableUnits(
	variant: Variant,
	cartToken: string | null = null
): Promise<number> {
	const [committed, own] = await Promise.all([
		cartRepository.committedUnits(variant.id),
		cartToken ? ownHeldUnits(cartToken, variant.id) : Promise.resolve(0)
	]);
	return Math.max(0, sellableStock(variant) - committed + own);
}

/**
 * Units of one variant held by this cart's OWN unpaid orders. They are this
 * buyer's already, so they count as available to them and to nobody else.
 */
export async function ownHeldUnits(cartToken: string, variantId: string): Promise<number> {
	const holds = await cartRepository.cartPendingHolds(cartKeyPrefix(cartToken));
	return holds.filter((h) => h.variantId === variantId).reduce((n, h) => n + h.units, 0);
}

/** Every size of a product with its live availability. Sold-out sizes stay in the list. */
export async function sizeOffers(product: Product): Promise<SizeOffer[]> {
	return Promise.all(
		product.variants.map(async (variant) => {
			const remaining = await availableUnits(variant);
			return {
				variantId: variant.id,
				size: variant.size,
				colourwayId: variant.colourwayId,
				sku: variant.sku,
				soldOut: remaining <= 0,
				remaining
			};
		})
	);
}
