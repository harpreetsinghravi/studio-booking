# Included in every static location (nginx drops server-level add_header when a location adds its own).
# CSP: scripts only from this origin, with Trusted Types for the policies Angular and Angular CDK use.
# style-src: Angular's runtime component styles carry a per-request nonce ($request_id, injected into index.html as
# ngCspNonce by sub_filter in location /), so no 'unsafe-inline'.
add_header Content-Security-Policy "default-src 'self'; script-src 'self'; style-src 'self' 'nonce-$request_id'; img-src 'self' data:; font-src 'self'; connect-src 'self'; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'; require-trusted-types-for 'script'; trusted-types angular angular#bundler angular#components" always;
add_header X-Content-Type-Options "nosniff" always;
add_header X-Frame-Options "DENY" always;
add_header Referrer-Policy "strict-origin-when-cross-origin" always;
add_header Permissions-Policy "camera=(), microphone=(), geolocation=(), payment=(), usb=()" always;
add_header Cross-Origin-Opener-Policy "same-origin" always;
add_header Cross-Origin-Resource-Policy "same-origin" always;
# No Cross-Origin-Embedder-Policy: payment iframes (e.g. Stripe) don't support cross-origin isolation.
# NFR-29: "noindex" until APP_SEARCH_INDEXING is true; $robots_tag (templates/) is then empty and nginx sends nothing.
add_header X-Robots-Tag $robots_tag always;
