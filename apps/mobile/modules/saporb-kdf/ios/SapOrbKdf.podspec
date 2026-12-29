Pod::Spec.new do |s|
  s.name           = 'SapOrbKdf'
  s.version        = '1.0.0'
  s.summary        = 'Native PBKDF2 key derivation for SapOrb'
  s.description    = 'Native PBKDF2 key derivation for SapOrb'
  s.license        = 'Apache-2.0'
  s.author         = 'SapOrb contributors'
  s.homepage       = 'https://github.com/Rizkysap-Dev/SapOrb'
  s.platforms      = { :ios => '16.4' }
  s.swift_version  = '5.9'
  s.source         = { git: 'https://github.com/Rizkysap-Dev/SapOrb.git' }
  s.static_framework = true

  s.dependency 'ExpoModulesCore'

  s.source_files = '**/*.swift'
  s.pod_target_xcconfig = {
    'DEFINES_MODULE' => 'YES'
  }
end
