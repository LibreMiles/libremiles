.DEFAULT_GOAL := help

MOBILE_DIR := apps/mobile
ANDROID_METRO_PORT := 8091
IOS_METRO_PORT := 8092
WEB_METRO_PORT := 8093
MOBILE_RESTART := node $(MOBILE_DIR)/scripts/restart-metro.cjs
MOBILE_NPM := npm --prefix $(MOBILE_DIR)
WEBSITE_PORT ?= 8000
DOCS_DIR := docs/site
DOCS_PORT ?= 3000
DOCS_NPM := npm --prefix $(DOCS_DIR)
DB_TEST_NPM := npm --prefix supabase/tests
SUPABASE ?= npx supabase
NAME ?=
DB_URL ?=

.PHONY: help website docs-install docs-build docs-test docs-serve mobile-install mobile-port-free mobile-ios mobile-ios-go mobile-ios-install mobile-android mobile-android-go mobile-android-install mobile-simulators mobile-two-device-sync mobile-web mobile-typecheck mobile-test-unit \
	sb-start sb-up sb-stop sb-restart sb-status sb-reset sb-push sb-migration-new sb-diff sb-login db-test db-test-integration mobile-lint mobile-format-check mobile-test-component

help:
	@echo "make website           Serve the website at http://localhost:$(WEBSITE_PORT)"
	@echo "make mobile-install    Install locked mobile dependencies"
	@echo "make mobile-ios        Build and open LibreMiles native dev app on iOS Simulator"
	@echo "make mobile-ios-go     Open the lightweight iOS Expo Go preview (no partner sync)"
	@echo "make mobile-ios-install Build with apps/mobile/.env.iphone and install on a USB-connected iPhone"
	@echo "make mobile-android    Build and open LibreMiles native dev app on an Android emulator"
	@echo "make mobile-android-go Open the lightweight Expo Go preview (no partner sync)"
	@echo "make mobile-android-install Install standalone QA app on a USB Android phone using .env.android"
	@echo "make android-beta-apk  Build a signed candidate from a verified release tag (see docs/android-release.md)"
	@echo "make mobile-simulators Build and open both native simulators in parallel"
	@echo "make mobile-two-device-sync Verify Wallet sync across fresh synthetic iOS and Android devices"
	@echo "Set ANDROID_SERIAL to select a specific device from adb devices -l."
	@echo "make mobile-web        Open the Expo web preview"
	@echo "make mobile-typecheck  Check mobile TypeScript"
	@echo "make mobile-test-unit Run mobile unit tests (automatically discovered)"
	@echo "make mobile-test-component Run React Native behavior tests"
	@echo "make mobile-lint      Lint mobile code and tests"
	@echo "make mobile-format-check Check formatting for mobile source and test tooling"
	@echo "Metro defaults: Android $(ANDROID_METRO_PORT), iOS $(IOS_METRO_PORT), web $(WEB_METRO_PORT). Set MOBILE_PORT to override."
	@echo "Set WEBSITE_PORT to override the website port ($(WEBSITE_PORT))."
	@echo ""
	@echo "Developer handbook:"
	@echo "make docs-install      Install locked handbook dependencies"
	@echo "make docs-build        Build the handbook and check links"
	@echo "make docs-test         Build and smoke-test handbook pages and search"
	@echo "make docs-serve        Serve the built handbook at http://127.0.0.1:$(DOCS_PORT)"
	@echo "Set DOCS_PORT to override the local handbook port."
	@echo ""
	@echo "make db-test           Run the isolated Feed SQL fixture (no Docker)"
	@echo "make db-test-integration  Run Wallet/Feed API and migration tests in disposable Supabase"
	@echo ""
	@echo "Local Supabase:"
	@echo "make sb-start          Start the local Supabase stack"
	@echo "make sb-up             Start local Supabase containers if not already running"
	@echo "make sb-stop           Stop the local Supabase stack"
	@echo "make sb-restart        Restart the local Supabase stack"
	@echo "make sb-status         Show local Supabase service status"
	@echo "make sb-reset          Reset the local database and reapply migrations plus configured seed files"
	@echo "make sb-push           Push local migrations to the local database"
	@echo "make sb-migration-new  Create a migration: make sb-migration-new NAME=describe_change"
	@echo "make sb-diff           Generate a migration diff: make sb-diff NAME=describe_change [DB_URL=postgresql://...]"
	@echo "make sb-login          Log in to the Supabase CLI"
	@echo "Set NAME for sb-migration-new and sb-diff. Set DB_URL to diff against a specific database."

website:
	python3 -m http.server $(WEBSITE_PORT) --bind 127.0.0.1 --directory apps/website

docs-install:
	$(DOCS_NPM) ci

docs-build:
	$(DOCS_NPM) run build

docs-test: docs-build
	node --test $(DOCS_DIR)/build.test.cjs

docs-serve:
	$(DOCS_NPM) run serve -- --port $(DOCS_PORT) --no-open

mobile-install:
	$(MOBILE_NPM) ci

mobile-port-free:
	$(MOBILE_RESTART) "$(or $(MOBILE_PORT),$(IOS_METRO_PORT))"

mobile-ios: mobile-port-free
	cd $(MOBILE_DIR) && ./node_modules/.bin/expo run:ios --port "$(or $(MOBILE_PORT),$(IOS_METRO_PORT))"

mobile-ios-go: mobile-port-free
	cd $(MOBILE_DIR) && ./node_modules/.bin/expo start --go --ios --localhost --port "$(or $(MOBILE_PORT),$(IOS_METRO_PORT))"

mobile-ios-install:
	@lock="$(MOBILE_DIR)/.expo/ios-device/install.lock"; \
	if [ -e "$$lock" ]; then \
		if pgrep -f "install-ios-device|xcodebuild|devicectl" >/dev/null 2>&1; then \
			echo "An iPhone install is currently running; leaving $$lock in place."; \
			exit 1; \
		fi; \
		echo "Removing stale iPhone install lock $$lock…"; \
		rmdir "$$lock" 2>/dev/null || rm -rf "$$lock"; \
	fi
	# USB test installs do not need Sentry build artifact uploads.
	SENTRY_DISABLE_AUTO_UPLOAD="$${SENTRY_DISABLE_AUTO_UPLOAD:-true}" node $(MOBILE_DIR)/scripts/install-ios-device.cjs

mobile-simulators:
ifneq ($(strip $(MOBILE_PORT)),)
	@echo "mobile-simulators needs separate ports; unset MOBILE_PORT (iOS $(IOS_METRO_PORT), Android $(ANDROID_METRO_PORT))." >&2
	@exit 2
else
	+$(MAKE) -j2 mobile-ios mobile-android
endif

mobile-two-device-sync:
	@python3 apps/mobile/e2e/two-device/run.py

mobile-android-go:
	node $(MOBILE_DIR)/scripts/ensure-android-emulator.cjs
	$(MOBILE_RESTART) "$(or $(MOBILE_PORT),$(ANDROID_METRO_PORT))"
	node $(MOBILE_DIR)/scripts/start-android-go.cjs "$(or $(MOBILE_PORT),$(ANDROID_METRO_PORT))"

mobile-android:
	node $(MOBILE_DIR)/scripts/ensure-android-emulator.cjs
	$(MOBILE_RESTART) "$(or $(MOBILE_PORT),$(ANDROID_METRO_PORT))"
	node $(MOBILE_DIR)/scripts/run-android.cjs emulator "$(or $(MOBILE_PORT),$(ANDROID_METRO_PORT))"

mobile-android-install:
	node $(MOBILE_DIR)/scripts/run-android.cjs usb

mobile-web:
	$(MOBILE_RESTART) "$(or $(MOBILE_PORT),$(WEB_METRO_PORT))"
	$(MOBILE_NPM) run web -- --localhost --port "$(or $(MOBILE_PORT),$(WEB_METRO_PORT))"

mobile-typecheck:
	$(MOBILE_NPM) run typecheck

mobile-test-unit:
	$(MOBILE_NPM) test

mobile-test-component:
	$(MOBILE_NPM) run test:component

mobile-lint:
	$(MOBILE_NPM) run lint

mobile-format-check:
	$(MOBILE_NPM) run format:check

db-test:
	$(DB_TEST_NPM) ci --ignore-scripts --no-audit --no-fund
	$(DB_TEST_NPM) test

db-test-integration:
	bash supabase/tests/with-local-stack.sh bash -e -c 'node supabase/tests/full-stack.mjs && bash supabase/tests/run-wallet-membership-link.sh'

sb-migration-new: ## Create a new migration: make sb-migration-new NAME=describe_change
	@test -n "$(NAME)" || (echo "NAME is required. Example: make sb-migration-new NAME=add_profile_indexes" && exit 1)
	$(SUPABASE) migration new $(NAME)

sb-diff: ## Generate a migration diff: make sb-diff NAME=describe_change [DB_URL=postgresql://...]
	@test -n "$(NAME)" || (echo "NAME is required. Example: make sb-diff NAME=normalize_lesson_content" && exit 1)
	@if [ -n "$(DB_URL)" ]; then \
		$(SUPABASE) db diff --db-url "$(DB_URL)" -f $(NAME); \
	else \
		$(SUPABASE) db diff -f $(NAME); \
	fi

sb-start: ## Start the local Supabase stack
	$(SUPABASE) start

sb-up: ## Start local Supabase containers if not already running
	@if ! $(SUPABASE) status >/dev/null 2>&1; then \
		echo "Starting local Supabase stack..."; \
		$(SUPABASE) start || echo "Warning: Could not start local Supabase. Ensure Docker Desktop is running."; \
	else \
		echo "Local Supabase stack is already running."; \
	fi

sb-stop: ## Stop the local Supabase stack
	$(SUPABASE) stop

sb-restart: sb-stop sb-start ## Restart the local Supabase stack

sb-status: ## Show local Supabase service status
	$(SUPABASE) status

sb-push: ## Push local migrations to the local database
	$(SUPABASE) db push --local

sb-reset: ## Reset the local database and reapply migrations plus configured seed files
	$(SUPABASE) db reset

sb-login: ## Log in to the Supabase CLI
	$(SUPABASE) login

.PHONY: android-beta-apk
android-beta-apk:
	node apps/mobile/scripts/build-beta-apk.cjs
