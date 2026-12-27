# Even --ignore-scripts builds must not silently ship the upstream default store.
webview = File.expand_path('../../../node_modules/react-native-webview/apple/RNCWebViewImpl.m', __dir__)
unless File.file?(webview) && File.read(webview).include?('NSClassFromString(@"LMPartnerStoreResolver")')
  raise 'LibreMiles iOS WebView isolation patch missing. Run npm ci in apps/mobile before pod install.'
end

Pod::Spec.new do |s|
  s.name = 'PartnerSession'
  s.version = '1.0.0'
  s.summary = 'Remove partner website sessions from the LibreMiles WebView.'
  s.homepage = 'https://libremiles.com'
  s.author = 'LibreMiles'
  s.license = { :type => 'Local' }
  s.source = { :path => '.' }
  s.platform = :ios, '17.0'
  s.swift_version = '5.9'
  s.static_framework = true
  s.source_files = '*.swift'
  s.frameworks = 'WebKit'
  s.dependency 'ExpoModulesCore'
end
