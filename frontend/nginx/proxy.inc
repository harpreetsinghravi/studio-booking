proxy_http_version 1.1;
proxy_set_header Connection "";
proxy_set_header Host $host;
proxy_set_header X-Real-IP $remote_addr;
# Overwrite, never append: a client-supplied X-Forwarded-For must not reach the API, whose per-IP sign-in limit
# keys on the client address (ADR-007 §3, OI-2, ClientIpForgeryIT). Behind the Caddy edge (A4) use the realip module
# first (set_real_ip_from the edge's network), so $remote_addr is the visitor and not the edge.
proxy_set_header X-Forwarded-For $remote_addr;
proxy_set_header X-Forwarded-Proto $scheme;
proxy_set_header X-Forwarded-Host $host;
proxy_read_timeout 30s;
