proxy_http_version 1.1;
proxy_set_header Connection "";
proxy_set_header Host $host;
proxy_set_header X-Real-IP $remote_addr;
# Overwrite, never append: a client-supplied X-Forwarded-For must not reach the API, whose per-IP sign-in limit
# keys on the client address (ADR-007 §3, OI-2, ClientIpForgeryIT). Behind the Caddy edge $remote_addr is the
# visitor's address as the edge saw it: docker-compose.prod.yml makes nginx trust that one peer (NginxRealIpIT).
proxy_set_header X-Forwarded-For $remote_addr;
proxy_set_header X-Forwarded-Proto $scheme;
proxy_set_header X-Forwarded-Host $host;
proxy_read_timeout 30s;
