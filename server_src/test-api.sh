#!/bin/bash
# Test every API endpoint with curl. Start the server first (npm start), then: bash test-api.sh
# Each check compares the HTTP status (and part of the answer) with what we expect.
URL=${URL:-http://127.0.0.1:3000/api}
U="demo$RANDOM$RANDOM"   # new random user each run, so register never clashes
MONTH=$(date +%Y-%m)
TOKEN=none
FAILED=0

# check "name" status "expected text" METHOD path [json body]   (the answer is kept in $OUT)
check() {
  OUT=$(curl -s -w ' HTTP %{http_code}' -X "$4" "$URL$5" -H "Authorization: Bearer $TOKEN" \
    -H 'Content-Type: application/json' ${6:+-d "$6"})
  if [[ $OUT == *"$3"*"HTTP $2" ]]; then echo "PASS  $1"; else echo "FAIL  $1: $OUT"; FAILED=1; fi
}
expense() { echo "{\"store\":\"7-Eleven\",\"category\":\"Food\",\"date\":\"$MONTH-04\",\"items\":$1}"; }

LOGIN="{\"username\":\"$U\",\"password\":\"pw\"}"
check "1. register"            201 "$U"           POST /auth/register "$LOGIN"
check "1. register again"      409 "exists"       POST /auth/register "$LOGIN"
check "2. login wrong"         401 "wrong"        POST /auth/login "{\"username\":\"$U\",\"password\":\"bad\"}"
check "2. login"               200 "token"        POST /auth/login "$LOGIN"
TOKEN=$(echo "$OUT" | sed 's/.*"token":"\([^"]*\)".*/\1/')

check "6. add, server totals"  201 '"total":60'   POST /expenses "$(expense '[{"name":"Rice ball","price":35},{"name":"Tea","price":25}]')"
ID=$(echo "$OUT" | sed 's/.*"id":\([0-9]*\).*/\1/')
check "6. no items"            400 "item"         POST /expenses "$(expense '[]')"
check "6. negative price"      400 "price"        POST /expenses "$(expense '[{"name":"Tea","price":-5}]')"
check "6. price too big"       400 "price"        POST /expenses "$(expense '[{"name":"Tea","price":1e307}]')"
check "6. price rounds to 0"   400 "price"        POST /expenses "$(expense '[{"name":"Tea","price":0.001}]')"
check "6. date not real"       400 "date"         POST /expenses "{\"store\":\"7-Eleven\",\"category\":\"Food\",\"date\":\"2026-02-31\",\"items\":[{\"name\":\"Tea\",\"price\":5}]}"
check "4. list month"          200 "Rice ball"    GET "/expenses?month=$MONTH"
check "4. list by category"    200 '"data":[]'    GET "/expenses?month=$MONTH&category=Drinks"
check "4. month 13"            400 "month"        GET "/expenses?month=2026-13"
check "5. get one"             200 "7-Eleven"     GET /expenses/$ID
check "5. get missing"         404 "not found"    GET /expenses/99999999
check "7. edit, new total"     200 '"total":0.3'  PUT /expenses/$ID "$(expense '[{"name":"A","price":0.1},{"name":"B","price":0.2}]')"
check "10. budget as text"     200 "2000"         PUT /budget "{\"month\":\"$MONTH\",\"amount\":\"2000\"}"
check "10. budget too big"     400 "budget"       PUT /budget "{\"month\":\"$MONTH\",\"amount\":1000000001}"
check "10. budget null"        400 "budget"       PUT /budget "{\"month\":\"$MONTH\",\"amount\":null}"
check "10. set budget"         200 "1000"         PUT /budget "{\"month\":\"$MONTH\",\"amount\":1000}"
check "9. budget"              200 '"spent":0.3'  GET "/budget?month=$MONTH"
check "9. month 13"            400 "month"        GET "/budget?month=2026-13"
check "8. delete"              200 "deletedId"    DELETE /expenses/$ID
check "3. logout"              200 "logged out"   POST /auth/logout
check "after logout"           401 "Not logged"   GET /expenses

exit $FAILED
