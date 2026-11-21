import tailwindcss from '@tailwindcss/vite';
import adapter from '@sveltejs/adapter-cloudflare';
import { sveltekit } from '@sveltejs/kit/vite';
import { defineConfig } from 'vite';

export default defineConfig({
	plugins: [
		tailwindcss(),
		sveltekit({
			compilerOptions: {
				// Force runes mode for the project, except for libraries. Can be removed in svelte 6.
				runes: ({ filename }) =>
					filename.split(/[/\\]/).includes('node_modules') ? undefined : true
			},

			// Hosted on Cloudflare Workers; see wrangler.jsonc and docs/cms-setup.md.
			adapter: adapter(),

			// The built-in origin check refuses posts with no Origin header,
			// which Instagram's and Facebook's in-app browsers send — Add to cart
			// failed there. src/lib/server/csrf.ts runs a check they pass instead
			// (wired first in hooks.server.ts).
			csrf: { trustedOrigins: ['*'] }
		})
	]
});
