/**
 * RW-018 — Typed server environment.
 *
 * Uses $env/dynamic/private, so values are read at runtime rather than frozen
 * at build time: the app builds and runs with no database configured, which is
 * what keeps the mock catalogue path working.
 *
 * This module lives under src/lib/server, so SvelteKit refuses to bundle it
 * into client code. Nothing here may ever be re-exported from a shared module.
 */
import { env } from '$env/dynamic/private';
import { env as publicEnv } from '$env/dynamic/public';

function optional(name: string): string | undefined {
	// $env/dynamic/private EXCLUDES every PUBLIC_-prefixed variable, so reading
	// PUBLIC_SUPABASE_URL from it always came back undefined and the backend
	// could never switch on. Public names are read from the public module.
	const value = name.startsWith('PUBLIC_')
		? (publicEnv as Record<string, string | undefined>)[name]
		: env[name];
	return value && value.length > 0 ? value : undefined;
}

/** Throws at the point of use, not at import, so unconfigured routes stay dead. */
export function required(name: string): string {
	const value = optional(name);
	if (!value) {
		throw new Error(
			`Missing required environment variable ${name}. ` +
				`Copy .env.example to .env and fill it in.`
		);
	}
	return value;
}

/**
 * Supabase renamed its keys: the publishable key (sb_publishable_…) replaces
 * the anon key, and the secret key (sb_secret_…) the service-role key. Either
 * name works; the new one wins when both are set.
 */
const ANON_KEY_NAMES = ['PUBLIC_SUPABASE_PUBLISHABLE_KEY', 'PUBLIC_SUPABASE_ANON_KEY'];
const SERVICE_KEY_NAMES = ['SUPABASE_SECRET_KEY', 'SUPABASE_SERVICE_ROLE_KEY'];

function firstOf(names: string[]): string | undefined {
	for (const name of names) {
		const value = optional(name);
		if (value) return value;
	}
	return undefined;
}

function requiredOneOf(names: string[]): string {
	const value = firstOf(names);
	if (!value) {
		throw new Error(
			`Missing required environment variable ${names.join(' or ')}. ` +
				`Copy .env.example to .env and fill it in.`
		);
	}
	return value;
}

export const SUPABASE_URL = () => required('PUBLIC_SUPABASE_URL');
export const SUPABASE_ANON_KEY = () => requiredOneOf(ANON_KEY_NAMES);

/** BYPASSES RLS. Server-only, and only for the paths that genuinely need it. */
export const SUPABASE_SERVICE_ROLE_KEY = () => requiredOneOf(SERVICE_KEY_NAMES);

export const CRON_SECRET = () => required('CRON_SECRET');

/** The cron secret when set, or undefined — for endpoints that refuse rather than throw. */
export const optionalCronSecret = () => optional('CRON_SECRET');

/** Default window an order may sit unpaid before its stock goes back on sale. */
const DEFAULT_PAYMENT_WINDOW_MINUTES = 10;

/**
 * How long a pending_payment order holds its stock, in ms.
 * ORDER_PAYMENT_WINDOW_MINUTES, default 10. Fractions are accepted (handy for
 * testing); anything unparseable or negative falls back to the default.
 */
export function orderPaymentWindowMs(): number {
	const raw = optional('ORDER_PAYMENT_WINDOW_MINUTES');
	const minutes = raw === undefined ? NaN : Number(raw);
	const value = Number.isFinite(minutes) && minutes >= 0 ? minutes : DEFAULT_PAYMENT_WINDOW_MINUTES;
	return Math.round(value * 60_000);
}

/**
 * How long past its payment window an unpaid order is left before the sweep
 * cancels it. The payment screen closes AT the window, but a UPI approval or
 * card 3-D Secure step started just before it can capture a little after;
 * cancelling in that gap turns a real payment into a refund. A quarter of
 * the window, at most two minutes.
 */
export function orderExpiryCutoffMs(): number {
	const windowMs = orderPaymentWindowMs();
	return windowMs + Math.min(120_000, Math.round(windowMs / 4));
}

/**
 * RW-046 — one environment variable switches the catalogue between the mock
 * fixtures and Postgres, with no other code change.
 */
export function catalogueSource(): 'mock' | 'supabase' {
	const requested = optional('CATALOGUE_SOURCE');
	if (requested === 'mock' || requested === 'supabase') return requested;

	// Once the three backend values exist, live storage is the default. Mock
	// mode remains available as an explicit local override.
	return isBackendConfigured() ? 'supabase' : 'mock';
}

export function isSupabaseConfigured(): boolean {
	return Boolean(optional('PUBLIC_SUPABASE_URL') && firstOf(ANON_KEY_NAMES));
}

export function isBackendConfigured(): boolean {
	return Boolean(isSupabaseConfigured() && firstOf(SERVICE_KEY_NAMES));
}
