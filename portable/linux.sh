#!/bin/sh
set -eu
cd "$(dirname "$0")"
work=$(mktemp -d)
trap 'rm -f "$work/play"; rmdir "$work"' EXIT
cp "Play Linux" "$work/play"
chmod 700 "$work/play"
A3_USB_SAVES="$PWD/Saves" "$work/play"
