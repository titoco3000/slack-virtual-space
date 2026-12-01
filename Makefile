# Chrome extension, no backend and no infra: there is nothing to plan or deploy.
.PHONY: install run build test typecheck zip clean

install:
	bun install --frozen-lockfile

# Rebuild dist/ on change. Load dist/ once via chrome://extensions > Load unpacked,
# then hit reload there and refresh Slack after each rebuild.
run:
	bun run scripts/build.ts --watch

build:
	bun run scripts/build.ts

test:
	bun test

typecheck:
	bun x tsc --noEmit -p .

# Zip for sharing with teammates (they load it unpacked too).
zip: build
	cd dist && rm -f ../slack-virtual-space.zip && zip -qr ../slack-virtual-space.zip . -x '*.map'

clean:
	rm -rf dist slack-virtual-space.zip
