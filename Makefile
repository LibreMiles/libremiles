.DEFAULT_GOAL := help

MOBILE_DIR := apps/mobile
MOBILE_PORT ?= 8091
MOBILE_NPM := npm --prefix $(MOBILE_DIR)
WEBSITE_PORT ?= 8000

.PHONY: help website mobile-install mobile-port-free mobile-ios mobile-ios-install mobile-android mobile-web mobile-typecheck mobile-test-unit

help:
	@echo "make website           Serve the website at http://localhost:$(WEBSITE_PORT)"
	@echo "make mobile-install    Install locked mobile dependencies"
	@echo "make mobile-ios        Build and open LibreMiles native dev app on iOS Simulator"
	@echo "make mobile-ios-install Build, install, and open LibreMiles on a USB-connected iPhone"
	@echo "make mobile-android    Open LibreMiles in Expo Go on Android Emulator"
	@echo "make mobile-web        Open the Expo web preview"
	@echo "make mobile-typecheck  Check mobile TypeScript"
	@echo "make mobile-test-unit Run wallet unit tests"
	@echo "Set MOBILE_PORT to override the default Metro port ($(MOBILE_PORT))."
	@echo "Set WEBSITE_PORT to override the website port ($(WEBSITE_PORT))."

website:
	python3 -m http.server $(WEBSITE_PORT) --bind 127.0.0.1 --directory apps/website

mobile-install:
	$(MOBILE_NPM) ci

mobile-port-free:
	@pids=$$(lsof -tiTCP:$(MOBILE_PORT) -sTCP:LISTEN 2>/dev/null || true); \
	if [ -n "$$pids" ]; then \
		for pid in $$pids; do \
			cmd=$$(ps -p $$pid -o command= 2>/dev/null || true); \
			case "$$cmd" in \
				*expo*|*metro*|*apps/mobile*) \
					echo "Stopping existing Expo/Metro process $$pid on port $(MOBILE_PORT)…"; \
					kill $$pid 2>/dev/null || true; \
					for _ in 1 2 3 4 5 6 7 8 9 10; do \
						kill -0 $$pid 2>/dev/null || break; \
						sleep 0.2; \
					done; \
					kill -9 $$pid 2>/dev/null || true; \
					;; \
				*) \
					echo "Port $(MOBILE_PORT) is in use by another process ($$pid): $$cmd"; \
					exit 1; \
					;; \
			esac; \
		done; \
	fi

mobile-ios: mobile-port-free
	cd $(MOBILE_DIR) && ./node_modules/.bin/expo run:ios --port $(MOBILE_PORT)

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
	node $(MOBILE_DIR)/scripts/install-ios-device.cjs

mobile-android:
	$(MOBILE_NPM) run android -- --go --localhost --port $(MOBILE_PORT)

mobile-web:
	$(MOBILE_NPM) run web -- --localhost --port $(MOBILE_PORT)

mobile-typecheck:
	$(MOBILE_NPM) run typecheck

mobile-test-unit:
	$(MOBILE_NPM) test
