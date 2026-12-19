Pod::Spec.new do |s|
  s.name = 'PartnerSession'
  s.version = '1.0.0'
  s.summary = 'Remove partner website sessions from the LibreMiles WebView.'
  s.homepage = 'https://libremiles.com'
  s.author = 'LibreMiles'
  s.license = { :type => 'Local' }
  s.source = { :path => '.' }
  s.platform = :ios, '16.4'
  s.swift_version = '5.9'
  s.static_framework = true
  s.source_files = '*.swift'
  s.frameworks = 'WebKit'
  s.dependency 'ExpoModulesCore'
end
