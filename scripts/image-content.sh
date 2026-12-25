#!/usr/bin/env bash
# The content key of the server image and of docker-image.yml's tests: the commit's files without docs/ and ios/,
# which the image does not get (.dockerignore) and no test there reads. The exception is ios/Tests/Fixtures, which
# the web tests share with the iPhone app's; a test that starts reading another file under docs/ or ios/ goes here too.
set -euo pipefail
git ls-tree -r "${1:-HEAD}" | awk -F'\t' '$2 !~ /^(docs|ios)\// || $2 ~ /^ios\/Tests\/Fixtures\//' | git hash-object --stdin
