# Chrome extension, no backend and no infra: there is nothing to plan or deploy.
BUMP ?= patch

.PHONY: install run build test typecheck zip release clean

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

# Bump the version in package.json (BUMP=patch|minor|major|x.y.z), commit and tag it,
# push, and publish the zip as a GitHub release. Needs a clean tree on main and `gh auth login`.
release:
	@git diff --quiet HEAD || { echo "Commit or stash your changes first."; exit 1; }
	@[ "$$(git branch --show-current)" = main ] || { echo "Release from main."; exit 1; }
	gh auth status
	bun test
	bun pm version $(BUMP) -m "Release v%s"
	$(MAKE) zip
	git push --follow-tags
	# Fixed asset name, so releases/latest/download/slack-virtual-space.zip always works.
	v=v$$(bun -p 'require("./package.json").version'); \
	gh release create $$v slack-virtual-space.zip --title $$v --generate-notes

clean:
	rm -rf dist slack-virtual-space.zip
