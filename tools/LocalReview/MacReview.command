#!/bin/zsh -f
set -eu
umask 077
export PATH="/usr/local/share/dotnet:/opt/homebrew/bin:/usr/bin:/bin"
export LC_ALL=C
D="$HOME/Library/Application Support/Evolution/MacReview"
runner=${0:A:h}/review.mjs
cd "$D"
if [[ -s running ]] && kill -0 "$(<running)" 2>/dev/null; then
    echo "Close the existing Mac review window before restarting."
    exit 1
fi
echo $$ > running
echo "Starting local Collaboration. Close the review tab to stop."
pg="$D/node_modules/@embedded-postgres/darwin-arm64/native/bin/pg_ctl"
"$pg" -D db status >/dev/null || "$pg" -D db -l "$D/pg.log" start
export ASPNETCORE_WEBROOT="$D/web" ASPNETCORE_ENVIRONMENT=Development ASPNETCORE_URLS=http://127.0.0.1:0
export Jwt__SigningKey=$(openssl rand -hex 32) Hosting__ServeClient=true LiveData__Enabled=false
export ConnectionStrings__Postgres="Host=$D;Database=postgres;Username=review;SSL Mode=Disable"
export Seed__Profile=install Tenancy__FallbackDomain=review.test AllowedHosts='127.0.0.1;review.test'
cd api
: > "$D/server.log"
python3 "${runner:h}/start-api.py" >"$D/server.log" 2>&1 &
pid=$!
unset Jwt__SigningKey ConnectionStrings__Postgres
cleanup() {
    kill $pid 2>/dev/null || true
    wait $pid 2>/dev/null || true
    "$pg" -D "$D/db" stop -m fast || true
    : > "$D/running"
}
trap cleanup EXIT
for i in {1..100}; do
    url=$(sed -n 's/.*Now listening on: \(http:\/\/127.0.0.1:[0-9]*\).*/\1/p' "$D/server.log" | head -1)
    if [[ -n "$url" ]] && curl -fs "$url/health" >/dev/null; then
        cd "$D"
        ./node "$runner" "$url" "$@"
        exit 0
    fi
    kill -0 $pid || break
    sleep .3
done
echo "Startup failed. See $D/server.log"
exit 1
