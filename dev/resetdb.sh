#!/bin/sh
# Recreate the local test database: stub + migration (+ optional seed)
P="psql -h /tmp/pg -p 54329 -U postgres -v ON_ERROR_STOP=1 -q"
D=$(dirname "$0")
$P -c "drop database if exists celpip with (force)" -c "create database celpip" >/dev/null 2>&1
$P -d celpip -f $D/supabase_stub.sql 2>&1 | grep -v NOTICE
$P -d celpip -f $D/../supabase/migrations/20261222000000_init.sql 2>&1 | grep -v NOTICE
[ -f $D/../supabase/seed.sql ] && $P -d celpip -f $D/../supabase/seed.sql 2>&1 | grep -v NOTICE
exit 0
