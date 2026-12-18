.DEFAULT_GOAL := help

MOBILE_DIR := apps/mobile
MOBILE_PORT ?= 8091
MOBILE_NPM := npm --prefix $(MOBILE_DIR)
WEBSITE_PORT ?= 8000

.PHONY: help website mobile-install mobile-ios mobile-ios-install mobile-android mobile-web mobile-typecheck mobile-test-unit

help:
	@echo "make website           Serve the website at http://localhost:$(WEBSITE_PORT)"
	@echo "make mobile-install    Install locked mobile dependencies"
	@echo "make mobile-ios        Open LibreMiles in Expo Go on iOS Simulator"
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

mobile-ios:
	$(MOBILE_NPM) run ios -- --go --localhost --port $(MOBILE_PORT)

mobile-ios-install:
	node $(MOBILE_DIR)/scripts/install-ios-device.cjs

mobile-android:
	$(MOBILE_NPM) run android -- --go --localhost --port $(MOBILE_PORT)

mobile-web:
	$(MOBILE_NPM) run web -- --localhost --port $(MOBILE_PORT)

mobile-typecheck:
	$(MOBILE_NPM) run typecheck

mobile-test-unit:
	$(MOBILE_NPM) test
