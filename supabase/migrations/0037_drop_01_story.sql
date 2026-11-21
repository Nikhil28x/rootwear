-- 0037 — Drop 01's story, rewritten at the client's request.
--
-- The story band sits just above "Select size". It now describes the tee
-- itself instead of the brand's opening line. A blank line separates
-- paragraphs; the storefront renders each one. Mirrors the fixture in
-- src/lib/server/drops/fixtures/drop-01-pineapple-haze.ts.

update public.drops
set story = E'Crafted from 30% hemp and 70% cotton, it’s built for the office, parties, the gym, and everywhere in between. It gets tougher with every wash, resists sweat and odor, and features a breathable waffle-knit texture that keeps you looking dope.\n\nWhy only smoke it? Wear it too.'
where id = 'drop-01';
